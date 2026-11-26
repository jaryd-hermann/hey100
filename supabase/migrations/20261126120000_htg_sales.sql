-- htg.chat: sales in the last 30 days alongside MRR (D26). Display only:
-- bands still come from MRR. Stripe needs the optional Charges: Read on the
-- key; RevenueCat reports it in the overview metrics we already read.

alter table public.revenue_connections add column sales_30d_cents bigint;
alter table public.revenue_checks add column sales_30d_cents bigint;

drop function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb);

create function public.admin_record_revenue(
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

revoke execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.admin_record_revenue(uuid, text, bigint, integer, integer, text, text, jsonb, bigint) to service_role;

create or replace function public.me()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
  asks_used integer;
begin
  if me is null then
    return null;
  end if;

  v_plan := app.user_plan(me);

  select count(*)::integer into asks_used
  from public.tldr_asks a
  join public.profiles p on p.id = a.user_id
  where a.user_id = me
    and a.created_at >= date_trunc('month', now() at time zone p.timezone) at time zone p.timezone;

  return (
    select jsonb_build_object(
      'profile', to_jsonb(p) - 'notification_prefs',
      'notification_prefs', p.notification_prefs,
      'product', (select to_jsonb(pr) from public.products pr where pr.user_id = me),
      'revenue', (
        select jsonb_build_object(
          'provider', rc.provider,
          'status', rc.status,
          'band_id', rc.band_id,
          'mrr_cents', rc.mrr_cents,
          'subscriptions', rc.subscriptions,
          'sales_30d_cents', rc.sales_30d_cents,
          'commits_90d', rc.commits_90d,
          'verified_at', rc.verified_at,
          'grace_until', rc.grace_until,
          'error', rc.error
        )
        from public.revenue_connections rc where rc.user_id = me
      ),
      'band_id', app.user_band(me),
      'plan', v_plan,
      'primary_group_id', app.primary_group(me),
      'invite_code', (select code from public.invite_codes where user_id = me),
      'entitlements', jsonb_build_object(
        'weekly_peeks_total', case when v_plan = 'pro' then app.setting_int('pro_peeks_per_week') else 0 end,
        'weekly_peeks_used', app.weekly_peeks_used(me),
        'peek_credits', app.peek_credits(me),
        'peek_band_range', case when v_plan = 'ultimate' then null else app.setting_int('pro_peek_band_range') end,
        'can_eavesdrop', v_plan = 'ultimate',
        'asks_total', case when v_plan = 'member' then app.setting_int('member_asks_per_month') end,
        'asks_used', asks_used,
        'category_changes_left', greatest(0, app.setting_int('category_changes_per_month') - (
          select count(*)::integer from public.category_changes c
          where c.user_id = me
            and c.created_at >= date_trunc('month', now() at time zone p.timezone) at time zone p.timezone
        ))
      )
    )
    from public.profiles p
    where p.id = me
  );
end;
$$;
