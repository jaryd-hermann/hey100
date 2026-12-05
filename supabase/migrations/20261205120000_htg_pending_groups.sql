-- Pending groups: a founder whose group would start empty waits for it and is
-- held in the nearest open group at or below their band until enough founders
-- are waiting (`group_open_min_members`, default 3); then it opens for all.
--
-- Pending groups have status 'pending', so every existing `status = 'active'`
-- filter (rollover, question drops, digests, agent, ladder, stats, joinable)
-- already skips them. Waiting founders live in app.group_waitlist, never in
-- memberships, so RLS, is_member and can_read_day are unchanged.

-- 1. Schema --------------------------------------------------------------------

alter table public.groups add column if not exists opened_at timestamptz;
update public.groups set opened_at = created_at where opened_at is null and status <> 'pending';

alter table public.groups drop constraint if exists groups_status_check;
alter table public.groups add constraint groups_status_check
  check (status in ('active', 'archived', 'pending'));
alter table public.groups alter column opened_at set default now();
alter table public.groups drop constraint if exists groups_opened_when_not_pending;
alter table public.groups add constraint groups_opened_when_not_pending
  check ((status = 'pending') = (opened_at is null));

create table if not exists app.group_waitlist (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists group_waitlist_group_idx on app.group_waitlist (group_id);
alter table app.group_waitlist enable row level security;
revoke all on app.group_waitlist from public, anon, authenticated;

insert into app.settings (key, value) values ('group_open_min_members', '3'::jsonb)
on conflict (key) do nothing;

-- 2. Helpers -------------------------------------------------------------------

create or replace function app.group_open_min()
returns integer
language sql
stable
security definer
set search_path = app
as $$
  select greatest(coalesce(app.setting_int('group_open_min_members'), 3), 1);
$$;

-- "$10–25k SaaS", "$10–25k Mixed", "$10–25k" (push titles, onboarding copy).
create or replace function app.group_title(p_group uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select b.label || case g.kind
      when 'category' then ' ' || c.short_label
      when 'mixed' then ' Mixed'
      else ''
    end
  from public.groups g
  join public.bands b on b.id = g.band_id
  left join public.categories c on c.slug = g.category
  where g.id = p_group;
$$;

create or replace function app.waitlist_count(p_group uuid)
returns integer
language sql
stable
security definer
set search_path = public, app
as $$
  select count(*)::integer
  from app.group_waitlist w
  join public.profiles p on p.id = w.user_id
  where w.group_id = p_group and p.banned_at is null;
$$;

-- Seeded test founders (dev-tools, seed:dev, seed:review) keep the old
-- behaviour so seeded bands get rooms straight away.
create or replace function app.skips_waitlist(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from auth.users u where u.id = p_user and u.email like '%.htg.test');
$$;

-- What the waiting founder sees: never member identities or MRR.
create or replace function app.pending_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'group_id', g.id,
    'status', 'pending',
    'label', app.group_label(g.id),
    'title', app.group_title(g.id),
    'band_id', g.band_id,
    'band_label', b.label,
    'category_label', case g.kind when 'category' then c.short_label when 'mixed' then 'Mixed' end,
    'min_members', app.group_open_min(),
    'waiting_for', greatest(app.group_open_min() - app.waitlist_count(g.id), 1),
    'since', w.created_at
  )
  from app.group_waitlist w
  join public.groups g on g.id = w.group_id and g.status = 'pending'
  join public.bands b on b.id = g.band_id
  left join public.categories c on c.slug = g.category
  where w.user_id = p_user;
$$;

-- The group a founder would join if rooms were never empty: an open group with
-- room for (band, category → mixed → all), else that slot's pending group,
-- else a new pending group for it.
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

-- Nearest open, non-empty group at or below the band (never above: band
-- gating). Same band first, then lower; own category, then mixed, then all.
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

-- Opens a pending group: waiting founders become members with it as their
-- primary (their holding group stays as a secondary they can leave), and
-- everyone in it gets a push. p_skip is a founder the caller is placing right
-- now (they see it in the app, and the caller writes their membership).
create or replace function app.open_group(p_group uuid, p_skip uuid default null)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g public.groups;
  w record;
  v_moved integer := 0;
  v_count integer;
  v_title text;
begin
  select * into g from public.groups where id = p_group;
  if g.id is null or g.status <> 'pending' then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('place_me:' || g.band_id));
  update public.groups set status = 'active', opened_at = now()
  where id = p_group and status = 'pending';
  if not found then
    return 0;
  end if;

  for w in
    select wl.user_id
    from app.group_waitlist wl
    join public.profiles p on p.id = wl.user_id
    where wl.group_id = p_group and wl.user_id is distinct from p_skip and p.banned_at is null
    order by wl.created_at
  loop
    update public.memberships set is_primary = false
    where user_id = w.user_id and is_primary;
    insert into public.memberships (user_id, group_id, is_primary)
    values (w.user_id, p_group, true)
    on conflict (user_id, group_id) do update
      set is_primary = true, left_at = null, left_reason = null, joined_at = now();
    v_moved := v_moved + 1;
  end loop;
  delete from app.group_waitlist where group_id = p_group;

  select count(*)::integer into v_count
  from public.memberships m
  where m.group_id = p_group and m.left_at is null;
  if p_skip is not null and not exists (
    select 1 from public.memberships where user_id = p_skip and group_id = p_group and left_at is null
  ) then
    v_count := v_count + 1;
  end if;

  v_title := app.group_title(p_group);
  perform app.enqueue_push(
    m.user_id, 'group_open', 'group_open:' || p_group,
    'Your ' || v_title || ' group is open',
    v_count || ' founders are in. Say hi.',
    '/group/' || p_group
  )
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.group_id = p_group and m.left_at is null and p.banned_at is null
    and m.user_id is distinct from p_skip;

  return v_moved;
end;
$$;

-- The group to make a founder's primary. Open target → that. Pending target →
-- wait for it and hold in app.holding_group, unless this founder makes the
-- threshold (opens it) or nothing open sits at or below their band (opens it
-- with them, as before: nobody is left without a group).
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
  v_target := app.find_target(p_band, p_category, p_timezone);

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

-- Safety sweep (cron): opens any pending group that has reached the threshold,
-- e.g. after group_open_min_members is lowered.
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
  for g in select id from public.groups where status = 'pending' order by created_at loop
    if app.waitlist_count(g) >= app.group_open_min() then
      perform app.open_group(g, null);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke all on function
  app.group_open_min(), app.group_title(uuid), app.waitlist_count(uuid), app.skips_waitlist(uuid),
  app.pending_for(uuid), app.find_target(text, text, text), app.holding_group(uuid, text, text),
  app.open_group(uuid, uuid), app.place_user(uuid, text, text, text), app.open_ready_groups()
from public, anon, authenticated;

-- 3. RPCs ----------------------------------------------------------------------

create or replace function public.my_pending_group()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select app.pending_for(auth.uid());
$$;
revoke execute on function public.my_pending_group() from public, anon;
grant execute on function public.my_pending_group() to authenticated;

create or replace function public.place_me()
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  prof public.profiles;
  v_band text;
  v_category text;
  v_group uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select * into prof from public.profiles where id = me;
  if prof.banned_at is not null then
    raise exception 'banned' using errcode = '42501';
  end if;
  if prof.access_granted_at is null and not prof.is_official and not prof.is_admin then
    raise exception 'invite_required' using errcode = 'P0001';
  end if;
  if prof.terms_accepted_at is null then
    raise exception 'terms_required' using errcode = 'P0001';
  end if;
  if prof.ai_consent_at is null then
    raise exception 'ai_consent_required' using errcode = 'P0001';
  end if;

  select category into v_category from public.products where user_id = me;
  if v_category is null then
    raise exception 'product_required' using errcode = 'P0001';
  end if;

  select band_id into v_band
  from public.revenue_connections
  where user_id = me and status = 'verified' and band_id is not null;
  if v_band is null then
    raise exception 'revenue_unverified' using errcode = 'P0001';
  end if;

  -- Already placed (a retry, the app was killed after placement, or the
  -- primary group was left on purpose: rejoining is a separate action).
  if exists (select 1 from public.memberships where user_id = me and is_primary) then
    update public.profiles
    set onboarded_at = coalesce(onboarded_at, now()), onboarding_step = 'placed'
    where id = me;
    return app.placement_summary(me);
  end if;

  v_group := app.place_user(me, v_band, v_category, prof.timezone);

  insert into public.memberships (user_id, group_id, is_primary)
  values (me, v_group, true)
  on conflict (user_id, group_id) do update set is_primary = true, left_at = null, left_reason = null;

  update public.profiles
  set primary_category = v_category,
      onboarded_at = coalesce(onboarded_at, now()),
      onboarding_step = 'placed'
  where id = me;

  return app.placement_summary(me);
end;
$$;

create or replace function public.change_primary_category(p_category text)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  prof public.profiles;
  v_from text;
  v_band text;
  v_used integer;
  v_limit integer := app.setting_int('category_changes_per_month');
  cur public.groups;
  v_target uuid;
  v_kind text;
begin
  select * into prof from public.profiles where id = me;
  if prof.id is null or prof.banned_at is not null then
    raise exception 'banned' using errcode = '42501';
  end if;
  if not exists (select 1 from public.categories where slug = p_category and active) then
    raise exception 'unknown_category' using errcode = 'P0001';
  end if;

  select category into v_from from public.products where user_id = me;
  if v_from is null then
    raise exception 'product_required' using errcode = 'P0001';
  end if;
  if v_from = p_category then
    raise exception 'same_category' using errcode = 'P0001';
  end if;

  select count(*)::integer into v_used
  from public.category_changes c
  where c.user_id = me
    and c.created_at >= date_trunc('month', now() at time zone prof.timezone) at time zone prof.timezone;
  if v_used >= v_limit then
    raise exception 'category_change_limit' using errcode = 'P0001';
  end if;

  v_band := app.user_band(me);
  if v_band is null then
    raise exception 'revenue_unverified' using errcode = 'P0001';
  end if;

  update public.products set category = p_category where user_id = me;
  update public.profiles set primary_category = p_category where id = me;
  insert into public.category_changes (user_id, from_category, to_category) values (me, v_from, p_category);

  select g.* into cur
  from public.memberships m join public.groups g on g.id = m.group_id
  where m.user_id = me and m.is_primary;

  -- Before a split everyone shares the band group, so nobody moves.
  v_kind := app.target_kind(v_band, p_category);
  if cur.id is not null and cur.status = 'active' and cur.band_id = v_band and cur.kind = v_kind
     and (v_kind <> 'category' or cur.category = p_category) then
    v_target := cur.id;
  else
    v_target := app.place_user(me, v_band, p_category, prof.timezone);
    if exists (select 1 from public.memberships where user_id = me and group_id = v_target and left_reason = 'removed') then
      raise exception 'removed' using errcode = '42501';
    end if;
    update public.memberships
    set is_primary = false,
        left_at = coalesce(left_at, now()),
        left_reason = coalesce(left_reason, 'category_change')
    where user_id = me and is_primary;
    insert into public.memberships (user_id, group_id, is_primary)
    values (me, v_target, true)
    on conflict (user_id, group_id) do update set is_primary = true, left_at = null, left_reason = null, joined_at = now();
  end if;

  return jsonb_build_object(
    'group_id', v_target,
    'moved', v_target is distinct from cur.id,
    'label', app.group_label(v_target),
    'changes_left', greatest(0, v_limit - v_used - 1)
  );
end;
$$;

create or replace function app.move_band(p_user uuid, p_band text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_tz text;
  v_cat text;
  v_old record;
  v_new uuid;
  v_other uuid;
  r record;
begin
  select timezone into v_tz from public.profiles where id = p_user;
  select category into v_cat from public.products where user_id = p_user;

  select m.group_id, m.left_at, m.left_reason, g.band_id into v_old
  from public.memberships m join public.groups g on g.id = m.group_id
  where m.user_id = p_user and m.is_primary
  limit 1;
  if not found or v_cat is null then
    return null;
  end if;

  -- A new band means a new wait (if any), and no secondary group above it.
  delete from app.group_waitlist where user_id = p_user;
  update public.memberships m set left_at = now(), left_reason = 'band_move'
  from public.groups g
  where g.id = m.group_id and m.user_id = p_user and not m.is_primary and m.left_at is null
    and app.band_rank(g.band_id) > app.band_rank(p_band);

  if v_old.band_id = p_band then
    return v_old.group_id;
  end if;

  v_new := app.place_user(p_user, p_band, v_cat, v_tz);

  update public.memberships
  set is_primary = false,
      left_at = coalesce(left_at, now()),
      left_reason = case when left_at is null then 'band_move' else left_reason end
  where user_id = p_user and is_primary;

  insert into public.memberships (user_id, group_id, is_primary, left_at, left_reason)
  values (
    p_user, v_new, true,
    case when v_old.left_at is null then null else now() end,
    case when v_old.left_at is null then null else 'left' end
  )
  on conflict (user_id, group_id) do update set
    is_primary = true,
    left_at = excluded.left_at,
    left_reason = excluded.left_reason,
    joined_at = now();

  for r in
    select m.group_id, g.kind, g.category
    from public.memberships m join public.groups g on g.id = m.group_id
    where m.user_id = p_user and not m.is_primary and m.left_at is null
      and g.band_id <> p_band and g.kind in ('category', 'mixed')
  loop
    update public.memberships set left_at = now(), left_reason = 'band_move'
    where user_id = p_user and group_id = r.group_id;

    select g.id into v_other
    from public.groups g
    where g.band_id = p_band and g.status = 'active' and g.kind = r.kind
      and g.category is not distinct from r.category and g.id <> v_new
    order by g.cohort
    limit 1;
    if v_other is not null then
      insert into public.memberships (user_id, group_id, is_primary)
      values (p_user, v_other, false)
      on conflict (user_id, group_id) do update set left_at = null, left_reason = null, joined_at = now()
      where public.memberships.left_reason is distinct from 'removed';
    end if;
  end loop;

  return v_new;
end;
$$;
revoke execute on function app.move_band(uuid, text) from public, anon, authenticated;

create or replace function app.placement_summary(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with g as (
    select gr.*
    from public.memberships m
    join public.groups gr on gr.id = m.group_id
    where m.user_id = p_user and m.is_primary and m.left_at is null
  ),
  stats as (
    select s.* from public.group_stats s join g on g.id = s.group_id
  ),
  own as (
    select
      count(*) as member_count,
      count(*) >= app.setting_int('combined_mrr_exact_min_members') as exact,
      sum(coalesce(rc.mrr_cents, b.midpoint_cents)) as exact_sum,
      sum(case when m.user_id = p_user then coalesce(rc.mrr_cents, b.midpoint_cents) else b.midpoint_cents end) as mine_plus_midpoints
    from public.memberships m
    join g on g.id = m.group_id
    left join public.revenue_connections rc on rc.user_id = m.user_id
    left join public.bands b on b.id = rc.band_id
    where m.left_at is null
  ),
  members as (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path)
                              order by m.joined_at), '[]'::jsonb) as preview
    from (
      select m.user_id, m.joined_at
      from public.memberships m join g on g.id = m.group_id
      where m.left_at is null
      order by m.joined_at
      limit 5
    ) m
    join public.profiles p on p.id = m.user_id
  ),
  next_up as (
    select b.*
    from public.bands b
    where b.sort > (select bb.sort from public.bands bb join g on g.band_id = bb.id)
    order by b.sort
    limit 3
  ),
  above as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'band_id', b.id,
             'label', b.label,
             'answers_today', coalesce(t.answers_today, 0),
             'founders', coalesce(t.founders, 0),
             'combined_mrr_cents', coalesce(t.combined_mrr_cents, 0),
             'combined_mrr_estimated', coalesce(t.estimated, false)
           ) order by b.sort desc), '[]'::jsonb) as bands
    from next_up b
    left join lateral (
      select sum(s.answers_today) as answers_today,
             sum(s.member_count) as founders,
             sum(s.combined_mrr_cents) as combined_mrr_cents,
             bool_or(s.member_count > 0 and s.member_count < app.setting_int('combined_mrr_exact_min_members')) as estimated
      from public.group_stats s
      join public.groups gr on gr.id = s.group_id
      where gr.band_id = b.id
    ) t on true
  )
  select jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'band_label', (select label from public.bands where id = g.band_id),
    'category_label', (select c.label from public.categories c where c.slug = (select primary_category from public.profiles where id = p_user)),
    'member_count', coalesce(stats.member_count, 0),
    'combined_mrr_cents', coalesce(case when own.exact then own.exact_sum else own.mine_plus_midpoints end, 0),
    'combined_mrr_estimated', not own.exact and own.member_count > 1,
    'answers_today', coalesce(stats.answers_today, 0),
    'members', members.preview,
    'today_question', (
      select dq.text from public.daily_questions dq
      where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
    ),
    'above', above.bands,
    'founders_above', (
      select count(*)::integer
      from public.memberships m
      join public.groups gr on gr.id = m.group_id
      join public.bands b on b.id = gr.band_id
      where m.left_at is null and m.is_primary
        and b.sort > (select bb.sort from public.bands bb where bb.id = g.band_id)
    ),
    'pending', app.pending_for(p_user)
  )
  from g
  left join stats on true
  cross join own
  cross join members
  cross join above;
$$;
revoke execute on function app.placement_summary(uuid) from public;

create or replace function public.my_band_change()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select case when rc.band_change is null then null else rc.band_change || jsonb_build_object(
    'from_label', (select label from public.bands where id = rc.band_change->>'from'),
    'to_label', (select label from public.bands where id = rc.band_change->>'to'),
    'group_label', app.group_label((rc.band_change->>'group_id')::uuid),
    'pending', app.pending_for(rc.user_id)
  ) end
  from public.revenue_connections rc
  where rc.user_id = auth.uid();
$$;

create or replace function public.admin_recheck_revenue(p_user uuid, p_mrr_cents bigint default null::bigint, p_subscriptions integer default null::integer, p_sales_30d_cents bigint default null::bigint, p_commits_90d integer default null::integer, p_error text default null::text)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  rc public.revenue_connections;
  v_band text;
  v_old_sort smallint;
  v_new_sort smallint;
  v_group uuid;
  v_result text := 'same';
  v_grace integer := app.setting_int('disconnect_grace_days');
  v_pending jsonb;
begin
  select * into rc from public.revenue_connections where user_id = p_user for update;
  if not found or rc.status <> 'verified' then
    return jsonb_build_object('result', 'skipped');
  end if;

  if p_error is not null then
    update public.revenue_connections
    set status = 'disconnected', grace_until = now() + make_interval(days => v_grace),
        error = p_error, last_checked_at = now()
    where user_id = p_user;
    insert into public.revenue_checks (user_id, provider, band_id) values (p_user, rc.provider, null);
    perform app.enqueue_push(
      p_user, 'account', 'reverify:' || p_user,
      'Your revenue connection stopped working',
      'Reconnect within ' || v_grace || ' days to keep your group.',
      '/settings'
    );
    return jsonb_build_object('result', 'grace');
  end if;

  if rc.provider = 'github' then
    -- Pre-revenue is the lowest band; GitHub can't show revenue to move up.
    v_band := rc.band_id;
  else
    v_band := app.band_for_mrr(greatest(coalesce(p_mrr_cents, 0), 0));
  end if;

  select sort into v_old_sort from public.bands where id = rc.band_id;
  select sort into v_new_sort from public.bands where id = v_band;

  update public.revenue_connections
  set mrr_cents = coalesce(p_mrr_cents, mrr_cents),
      subscriptions = coalesce(p_subscriptions, subscriptions),
      sales_30d_cents = coalesce(p_sales_30d_cents, sales_30d_cents),
      commits_90d = coalesce(p_commits_90d, commits_90d),
      last_checked_at = now(),
      error = null
  where user_id = p_user;

  if v_new_sort > v_old_sort then
    v_result := 'up';
  elsif v_new_sort < v_old_sort then
    if rc.below_band_since is not null
       and rc.below_band_since <= current_date - app.setting_int('band_down_min_days') then
      v_result := 'down';
    else
      v_result := 'below';
      update public.revenue_connections
      set below_band_since = coalesce(below_band_since, current_date)
      where user_id = p_user;
    end if;
  else
    update public.revenue_connections set below_band_since = null where user_id = p_user;
  end if;

  if v_result in ('up', 'down') then
    update public.revenue_connections set band_id = v_band, below_band_since = null where user_id = p_user;
    v_group := app.move_band(p_user, v_band);
    if v_group is not null then
      perform app.note_band_change(p_user, rc.band_id, v_band, v_group);
      v_pending := app.pending_for(p_user);
      if v_result = 'up' then
        perform app.enqueue_push(
          p_user, 'band_up', 'band:' || p_user,
          'You moved up to ' || (select label from public.bands where id = v_band),
          case when v_pending is not null
            then 'You unlocked the ' || (v_pending ->> 'title') || ' group. It opens when '
                 || (v_pending ->> 'min_members') || ' founders are in. We''ll let you know.'
            else 'Your new group is waiting: ' || app.group_label(v_group) || '.'
          end,
          '/band-change'
        );
      else
        perform app.enqueue_push(
          p_user, 'account', 'band:' || p_user,
          'Your group changed',
          'Your revenue has been in a lower band for two checks, so you''re now in ' || app.group_label(v_group) || '.',
          '/band-change'
        );
      end if;
    end if;
  end if;

  insert into public.revenue_checks (user_id, provider, mrr_cents, sales_30d_cents, band_id)
  values (p_user, rc.provider, p_mrr_cents, p_sales_30d_cents, v_band);

  return jsonb_build_object('result', v_result, 'band_id', v_band, 'group_id', v_group);
end;
$$;

-- 4. Sweep: open ready groups first so they get today's question in the same run.
do $$
begin
  perform cron.schedule(
    'htg-rollover-questions',
    '*/5 * * * *',
    $cron$select app.open_ready_groups(); select app.rollover_questions()$cron$
  );
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end;
$$;
