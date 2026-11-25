-- htg.chat Phase 3: your groups (leave, rejoin, join another category),
-- primary category change, revenue disconnect, profile activity.

/* ---------------------------------------------------------------- */
/* Picking a group (shared by place_me and category changes)        */
/* ---------------------------------------------------------------- */

-- Category group for the category, else the band's mixed group, else the
-- band-wide group (plan §6.6).
create or replace function app.target_kind(p_band text, p_category text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.groups where band_id = p_band and kind = 'category' and category = p_category and status = 'active') then 'category'
    when exists (select 1 from public.groups where band_id = p_band and kind = 'mixed' and status = 'active') then 'mixed'
    else 'band_all'
  end;
$$;

-- The first cohort of the target kind with room; a full slot opens the next
-- cohort. Takes the per-band lock so two placements can't overfill a cohort.
create or replace function app.pick_group(p_band text, p_category text, p_timezone text)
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
  where g.band_id = p_band
    and g.kind = v_kind
    and g.status = 'active'
    and (v_kind <> 'category' or g.category = p_category)
    and (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null) < v_cap
  order by g.cohort
  limit 1;

  if v_group is null then
    insert into public.groups (band_id, category, kind, cohort, timezone)
    select
      p_band,
      case when v_kind = 'category' then p_category end,
      v_kind,
      coalesce(max(g.cohort), 0) + 1,
      p_timezone
    from public.groups g
    where g.band_id = p_band
      and g.kind = v_kind
      and g.status = 'active'
      and (v_kind <> 'category' or g.category = p_category)
    returning id into v_group;
  end if;

  return v_group;
end;
$$;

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

  v_group := app.pick_group(v_band, v_category, prof.timezone);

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

/* ---------------------------------------------------------------- */
/* Your groups                                                      */
/* ---------------------------------------------------------------- */

-- Groups the user is in, plus ones they left on purpose (so they can rejoin).
create or replace function public.my_groups()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'kind', g.kind,
    'category', g.category,
    'is_primary', m.is_primary,
    'active', m.left_at is null,
    'can_rejoin', m.left_at is not null and g.band_id = app.user_band(auth.uid()),
    'member_count', (select count(*) from public.memberships x where x.group_id = g.id and x.left_at is null)
  ) order by m.left_at is not null, m.is_primary desc, m.joined_at), '[]'::jsonb)
  from public.memberships m
  join public.groups g on g.id = m.group_id
  where m.user_id = auth.uid()
    and g.status = 'active'
    and (m.left_at is null or m.left_reason = 'left');
$$;

-- Same-band category and mixed groups the user isn't in (plan §6.6). Empty
-- until the band has split.
create or replace function public.joinable_groups()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'category', g.category,
    'member_count', (select count(*) from public.memberships x where x.group_id = g.id and x.left_at is null)
  ) order by g.kind, g.category, g.cohort), '[]'::jsonb)
  from public.groups g
  where g.band_id = app.user_band(auth.uid())
    and g.status = 'active'
    and g.kind in ('category', 'mixed')
    and not exists (
      select 1 from public.memberships m
      where m.user_id = auth.uid() and m.group_id = g.id and (m.left_at is null or m.left_reason = 'removed')
    );
$$;

-- Leaving ends access to the group (including answered days) until rejoin.
-- Placement is unchanged: the primary row stays primary.
create or replace function public.leave_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  update public.memberships
  set left_at = now(), left_reason = 'left'
  where user_id = me and group_id = p_group and left_at is null;
  if not found then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
end;
$$;

-- Back into a group you left, or into another same-band category group.
create or replace function app.enter_group(p_user uuid, p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g public.groups;
  m public.memberships;
begin
  if (select banned_at from public.profiles where id = p_user) is not null then
    raise exception 'banned' using errcode = '42501';
  end if;
  if app.user_plan(p_user) = 'none' then
    raise exception 'plan_required' using errcode = 'P0001';
  end if;

  select * into g from public.groups where id = p_group and status = 'active';
  if g.id is null or g.band_id is distinct from app.user_band(p_user) then
    raise exception 'wrong_band' using errcode = 'P0001';
  end if;

  select * into m from public.memberships where user_id = p_user and group_id = p_group;
  if m.left_reason = 'removed' then
    raise exception 'removed' using errcode = '42501';
  end if;
  if m.user_id is not null and m.left_at is null then
    return;
  end if;

  if m.user_id is not null then
    update public.memberships
    set left_at = null, left_reason = null, joined_at = now()
    where user_id = p_user and group_id = p_group;
  elsif g.kind in ('category', 'mixed') then
    insert into public.memberships (user_id, group_id, is_primary) values (p_user, p_group, false);
  else
    raise exception 'not_joinable' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.rejoin_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not exists (select 1 from public.memberships where user_id = auth.uid() and group_id = p_group and left_reason = 'left') then
    raise exception 'not_left' using errcode = 'P0001';
  end if;
  perform app.enter_group(auth.uid(), p_group);
end;
$$;

create or replace function public.join_category_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.enter_group(auth.uid(), p_group);
end;
$$;

/* ---------------------------------------------------------------- */
/* Primary category change (2 per month)                            */
/* ---------------------------------------------------------------- */

-- Category drives placement, so after placement it only changes through
-- change_primary_category (which runs as the definer, not `authenticated`).
create or replace function app.guard_product_category()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.category is distinct from old.category
     and current_user = 'authenticated'
     and exists (select 1 from public.memberships where user_id = new.user_id) then
    raise exception 'use_change_primary_category' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger products_guard_category
  before update of category on public.products
  for each row execute function app.guard_product_category();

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
    v_target := app.pick_group(v_band, p_category, prof.timezone);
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

/* ---------------------------------------------------------------- */
/* Revenue disconnect                                               */
/* ---------------------------------------------------------------- */

-- The key is deleted now; the band holds for the grace window (plan §6.6),
-- then group access pauses until the user reconnects.
create or replace function public.disconnect_revenue()
returns timestamptz
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_until timestamptz := now() + make_interval(days => app.setting_int('disconnect_grace_days'));
begin
  update public.revenue_connections
  set status = 'disconnected', grace_until = v_until
  where user_id = me and status = 'verified';
  if not found then
    raise exception 'not_connected' using errcode = 'P0001';
  end if;
  delete from public.revenue_secrets where user_id = me;
  return v_until;
end;
$$;

/* ---------------------------------------------------------------- */
/* Profile activity ([ME], [R8])                                    */
/* ---------------------------------------------------------------- */

create or replace function public.profile_activity(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'answers', (select count(*) from public.messages where author_id = p_user and kind = 'answer' and deleted_at is null and hidden_at is null),
    'questions_asked', (select count(*) from public.question_candidates where author_user_id = p_user and source = 'member' and hidden_at is null),
    'questions_picked', (select count(*) from public.daily_questions where asked_by_user_id = p_user)
  )
  where auth.uid() is not null
    and not exists (select 1 from public.profiles where id = p_user and banned_at is not null);
$$;

/* ---------------------------------------------------------------- */
/* Grants                                                           */
/* ---------------------------------------------------------------- */

revoke all on function
  app.target_kind(text, text), app.pick_group(text, text, text), app.enter_group(uuid, uuid)
from public;
grant execute on function app.guard_product_category() to authenticated;

revoke all on function
  public.my_groups(), public.joinable_groups(), public.leave_group(uuid), public.rejoin_group(uuid),
  public.join_category_group(uuid), public.change_primary_category(text), public.disconnect_revenue(),
  public.profile_activity(uuid)
from public, anon;

grant execute on function
  public.my_groups(), public.joinable_groups(), public.leave_group(uuid), public.rejoin_group(uuid),
  public.join_category_group(uuid), public.change_primary_category(text), public.disconnect_revenue(),
  public.profile_activity(uuid)
to authenticated;
