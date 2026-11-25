-- htg.chat Phase 2: placement into a group after onboarding.

-- Everything [R2] "You're in" shows: the group, who is in it, combined MRR,
-- today's question and the bands above. Combined MRR follows D18 via group_stats.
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
  above as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'band_id', b.id,
             'label', b.label,
             'answers_today', coalesce((
               select sum(s.answers_today) from public.group_stats s
               join public.groups gr on gr.id = s.group_id
               where gr.band_id = b.id
             ), 0)
           ) order by b.sort), '[]'::jsonb) as bands
    from public.bands b
    where b.sort > (select bb.sort from public.bands bb join g on g.band_id = bb.id)
  )
  select jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'band_label', (select label from public.bands where id = g.band_id),
    'category_label', (select c.label from public.categories c where c.slug = (select primary_category from public.profiles where id = p_user)),
    'member_count', coalesce(stats.member_count, 0),
    'combined_mrr_cents', coalesce(stats.combined_mrr_cents, 0),
    'answers_today', coalesce(stats.answers_today, 0),
    'members', members.preview,
    'today_question', (
      select dq.text from public.daily_questions dq
      where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
    ),
    'above', above.bands
  )
  from g
  left join stats on true
  cross join members
  cross join above;
$$;

-- Category group for the user's category, else the band's mixed group, else
-- the band-wide group; the first cohort with room. A full slot opens the next
-- cohort of the same kind.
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
  v_kind text;
  v_group uuid;
  v_cap integer := app.setting_int('cohort_max_members');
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

  -- Already placed (a retry, or the app was killed after placement).
  if app.primary_group(me) is not null then
    update public.profiles
    set onboarded_at = coalesce(onboarded_at, now()), onboarding_step = 'placed'
    where id = me;
    return app.placement_summary(me);
  end if;

  -- Serialise placements per band so two sign-ups can't both overfill a cohort.
  perform pg_advisory_xact_lock(hashtext('place_me:' || v_band));

  v_kind := case
    when exists (select 1 from public.groups where band_id = v_band and kind = 'category' and category = v_category and status = 'active') then 'category'
    when exists (select 1 from public.groups where band_id = v_band and kind = 'mixed' and status = 'active') then 'mixed'
    else 'band_all'
  end;

  select g.id into v_group
  from public.groups g
  where g.band_id = v_band
    and g.kind = v_kind
    and g.status = 'active'
    and (v_kind <> 'category' or g.category = v_category)
    and (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null) < v_cap
  order by g.cohort
  limit 1;

  if v_group is null then
    insert into public.groups (band_id, category, kind, cohort, timezone)
    select
      v_band,
      case when v_kind = 'category' then v_category end,
      v_kind,
      coalesce(max(g.cohort), 0) + 1,
      prof.timezone
    from public.groups g
    where g.band_id = v_band
      and g.kind = v_kind
      and g.status = 'active'
      and (v_kind <> 'category' or g.category = v_category)
    returning id into v_group;
  end if;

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

create or replace function public.my_placement()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select app.placement_summary(auth.uid());
$$;

revoke execute on function app.placement_summary(uuid) from public;
grant execute on function public.place_me() to authenticated;
grant execute on function public.my_placement() to authenticated;

/* ---------------------------------------------------------------- */
/* Revenue verification (called by the revenue-verify edge function) */
/* ---------------------------------------------------------------- */

insert into app.settings (key, value) values ('prerevenue_min_commits_90d', '5')
on conflict (key) do nothing;

-- Records one verification. Stripe and RevenueCat map MRR to a band; GitHub
-- joins Pre-revenue with enough commits in 90 days. The key is kept so the
-- monthly re-check can run; it is deleted on disconnect and account deletion.
create or replace function public.admin_record_revenue(
  p_user uuid,
  p_provider text,
  p_mrr_cents bigint default null,
  p_subscriptions integer default null,
  p_commits_90d integer default null,
  p_github_login text default null,
  p_rc_project_id text default null,
  p_secret jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_band text;
  v_error text;
begin
  if p_provider = 'github' then
    if coalesce(p_commits_90d, 0) >= app.setting_int('prerevenue_min_commits_90d') then
      v_band := 'pre_revenue';
    else
      v_error := 'not_enough_commits';
    end if;
  else
    v_band := app.band_for_mrr(greatest(coalesce(p_mrr_cents, 0), 0));
  end if;

  -- A failed attempt never replaces a verified connection; it is only logged.
  if v_band is not null or not exists (
    select 1 from public.revenue_connections where user_id = p_user and status = 'verified'
  ) then
  insert into public.revenue_connections as rc (
    user_id, provider, status, band_id, mrr_cents, subscriptions, commits_90d,
    github_login, rc_project_id, verified_at, last_checked_at, below_band_since, grace_until, error
  ) values (
    p_user, p_provider,
    case when v_band is null then 'failed' else 'verified' end,
    v_band, p_mrr_cents, p_subscriptions, p_commits_90d, p_github_login, p_rc_project_id,
    case when v_band is null then null else now() end,
    now(), null, null, v_error
  )
  on conflict (user_id) do update set
    provider = excluded.provider,
    status = excluded.status,
    band_id = excluded.band_id,
    mrr_cents = excluded.mrr_cents,
    subscriptions = excluded.subscriptions,
    commits_90d = excluded.commits_90d,
    github_login = excluded.github_login,
    rc_project_id = excluded.rc_project_id,
    verified_at = excluded.verified_at,
    last_checked_at = now(),
    below_band_since = null,
    grace_until = null,
    error = excluded.error;
  end if;

  if v_band is not null and p_secret is not null then
    insert into public.revenue_secrets (user_id, provider, payload, updated_at)
    values (p_user, p_provider, p_secret, now())
    on conflict (user_id) do update set provider = excluded.provider, payload = excluded.payload, updated_at = now();
  end if;

  insert into public.revenue_checks (user_id, provider, mrr_cents, band_id)
  values (p_user, p_provider, p_mrr_cents, v_band);

  return jsonb_build_object(
    'status', case when v_band is null then 'failed' else 'verified' end,
    'provider', p_provider,
    'band_id', v_band,
    'band_label', (select label from public.bands where id = v_band),
    'mrr_cents', p_mrr_cents,
    'subscriptions', p_subscriptions,
    'commits_90d', p_commits_90d,
    'error', v_error
  );
end;
$$;

create or replace function public.admin_save_oauth_state(p_state text, p_user uuid, p_provider text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.revenue_oauth_states where created_at < now() - interval '1 hour';
  insert into public.revenue_oauth_states (state, user_id, provider) values (p_state, p_user, p_provider);
$$;

-- One use, 15 minutes.
create or replace function public.admin_take_oauth_state(p_state text)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with taken as (
    delete from public.revenue_oauth_states where state = p_state returning user_id, provider, created_at
  )
  select jsonb_build_object('user_id', user_id, 'provider', provider)
  from taken
  where created_at > now() - interval '15 minutes';
$$;

revoke execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.admin_save_oauth_state(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.admin_take_oauth_state(text) from public, anon, authenticated;
grant execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb) to service_role;
grant execute on function public.admin_save_oauth_state(text, uuid, text) to service_role;
grant execute on function public.admin_take_oauth_state(text) to service_role;

/* ---------------------------------------------------------------- */
/* Plans (called by revenuecat-webhook and sync-plan)                */
/* ---------------------------------------------------------------- */

-- A plan with no expiry was granted by hand (review account, comps), so a
-- lapsed store subscription must not take it away.
create or replace function public.admin_set_plan(p_user uuid, p_plan text, p_expires timestamptz default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  current_plan text;
  current_expires timestamptz;
begin
  if p_plan not in ('none', 'member', 'pro', 'ultimate') then
    raise exception 'bad_plan %', p_plan;
  end if;

  select plan, plan_expires_at into current_plan, current_expires from public.profiles where id = p_user;
  if not found then
    return null;
  end if;

  if p_plan = 'none' and current_plan <> 'none' and current_expires is null then
    return current_plan;
  end if;

  update public.profiles set plan = p_plan, plan_expires_at = p_expires where id = p_user;
  return p_plan;
end;
$$;

revoke execute on function public.admin_set_plan(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_set_plan(uuid, text, timestamptz) to service_role;
