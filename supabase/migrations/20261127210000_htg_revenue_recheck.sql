-- htg.chat: monthly revenue re-check (plan §6.5, spec §8).
-- Up a band: move now, celebrate. Down: move only when the previous check was
-- also below (two monthly checks in a row). A key that stops working starts
-- the disconnect grace; after it, user_band() is null and access pauses.

insert into app.settings (key, value) values
  ('revenue_recheck_days', '30'),
  ('band_down_min_days', '20')
on conflict (key) do nothing;

-- Last band move the user hasn't seen yet: {direction, from, to, group_id, at}.
alter table public.revenue_connections add column band_change jsonb;

/* ---------------------------------------------------------------- */
/* Moving bands                                                     */
/* ---------------------------------------------------------------- */

-- Moves the primary placement and every other category/mixed membership to
-- the same kind of group in the new band. A primary group left on purpose
-- stays left (the new row can be rejoined). Old days stay readable through
-- was_moved_from; DMs are untouched (D17).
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
  if v_old.band_id = p_band then
    return v_old.group_id;
  end if;

  v_new := app.pick_group(p_band, v_cat, v_tz);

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

-- Records the move for the app (celebration on the way up) and returns it.
create or replace function app.note_band_change(p_user uuid, p_from text, p_to text, p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_change jsonb;
begin
  v_change := jsonb_build_object(
    'direction', case when (select sort from public.bands where id = p_to) > (select sort from public.bands where id = p_from) then 'up' else 'down' end,
    'from', p_from,
    'to', p_to,
    'group_id', p_group,
    'at', now()
  );
  update public.revenue_connections set band_change = v_change where user_id = p_user;
  return v_change;
end;
$$;

/* ---------------------------------------------------------------- */
/* Re-verifying moves the user too                                  */
/* ---------------------------------------------------------------- */

create or replace function public.admin_record_revenue(
  p_user uuid,
  p_provider text,
  p_mrr_cents bigint default null,
  p_subscriptions integer default null,
  p_commits_90d integer default null,
  p_github_login text default null,
  p_rc_project_id text default null,
  p_secret jsonb default null,
  p_sales_30d_cents bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_band text;
  v_error text;
  v_prev text;
  v_group uuid;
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

  select band_id into v_prev from public.revenue_connections
  where user_id = p_user and status in ('verified', 'disconnected');

  -- A failed attempt never replaces a verified connection; it is only logged.
  if v_band is not null or not exists (
    select 1 from public.revenue_connections where user_id = p_user and status = 'verified'
  ) then
  insert into public.revenue_connections as rc (
    user_id, provider, status, band_id, mrr_cents, subscriptions, sales_30d_cents, commits_90d,
    github_login, rc_project_id, verified_at, last_checked_at, below_band_since, grace_until, error
  ) values (
    p_user, p_provider,
    case when v_band is null then 'failed' else 'verified' end,
    v_band, p_mrr_cents, p_subscriptions, p_sales_30d_cents, p_commits_90d, p_github_login, p_rc_project_id,
    case when v_band is null then null else now() end,
    now(), null, null, v_error
  )
  on conflict (user_id) do update set
    provider = excluded.provider,
    status = excluded.status,
    band_id = excluded.band_id,
    mrr_cents = excluded.mrr_cents,
    subscriptions = excluded.subscriptions,
    sales_30d_cents = excluded.sales_30d_cents,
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

  insert into public.revenue_checks (user_id, provider, mrr_cents, sales_30d_cents, band_id)
  values (p_user, p_provider, p_mrr_cents, p_sales_30d_cents, v_band);

  -- Reconnecting from Settings with a different band moves the user now.
  if v_band is not null and v_prev is not null and v_prev <> v_band then
    v_group := app.move_band(p_user, v_band);
    if v_group is not null then
      perform app.note_band_change(p_user, v_prev, v_band, v_group);
    end if;
  end if;

  return jsonb_build_object(
    'status', case when v_band is null then 'failed' else 'verified' end,
    'provider', p_provider,
    'band_id', v_band,
    'band_label', (select label from public.bands where id = v_band),
    'mrr_cents', p_mrr_cents,
    'subscriptions', p_subscriptions,
    'sales_30d_cents', p_sales_30d_cents,
    'commits_90d', p_commits_90d,
    'error', v_error
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* Monthly re-check (revenue-recheck edge function)                 */
/* ---------------------------------------------------------------- */

-- Verified connections due a check, with the stored read-only key.
create or replace function public.admin_due_rechecks(p_limit integer default 50)
returns table (user_id uuid, provider text, rc_project_id text, github_login text, secret jsonb)
language sql
stable
security definer
set search_path = public, app
as $$
  select rc.user_id, rc.provider, rc.rc_project_id, rc.github_login, s.payload
  from public.revenue_connections rc
  join public.revenue_secrets s on s.user_id = rc.user_id
  join public.profiles p on p.id = rc.user_id and p.banned_at is null
  where rc.status = 'verified'
    and coalesce(rc.last_checked_at, rc.verified_at, 'epoch') < now() - make_interval(days => app.setting_int('revenue_recheck_days'))
  order by coalesce(rc.last_checked_at, rc.verified_at) nulls first
  limit greatest(least(coalesce(p_limit, 50), 500), 1);
$$;

-- p_error set means the key no longer works (revoked, permission removed):
-- start the grace window. Transient provider errors should not call this.
create or replace function public.admin_recheck_revenue(
  p_user uuid,
  p_mrr_cents bigint default null,
  p_subscriptions integer default null,
  p_sales_30d_cents bigint default null,
  p_commits_90d integer default null,
  p_error text default null
)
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
      if v_result = 'up' then
        perform app.enqueue_push(
          p_user, 'band_up', 'band:' || p_user,
          'You moved up to ' || (select label from public.bands where id = v_band),
          'Your new group is waiting: ' || app.group_label(v_group) || '.',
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

revoke execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb, bigint) to service_role;
revoke execute on function public.admin_due_rechecks(integer) from public, anon, authenticated;
grant execute on function public.admin_due_rechecks(integer) to service_role;
revoke execute on function public.admin_recheck_revenue(uuid, bigint, integer, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.admin_recheck_revenue(uuid, bigint, integer, bigint, integer, text) to service_role;
revoke execute on function app.move_band(uuid, text) from public, anon, authenticated;
revoke execute on function app.note_band_change(uuid, text, text, uuid) from public, anon, authenticated;

/* ---------------------------------------------------------------- */
/* App: the move the user hasn't seen yet                           */
/* ---------------------------------------------------------------- */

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
    'group_label', app.group_label((rc.band_change->>'group_id')::uuid)
  ) end
  from public.revenue_connections rc
  where rc.user_id = auth.uid();
$$;

create or replace function public.ack_band_change()
returns void
language sql
security definer
set search_path = public, app
as $$
  update public.revenue_connections set band_change = null where user_id = auth.uid();
$$;

revoke execute on function public.my_band_change() from public, anon;
grant execute on function public.my_band_change() to authenticated;
revoke execute on function public.ack_band_change() from public, anon;
grant execute on function public.ack_band_change() to authenticated;
