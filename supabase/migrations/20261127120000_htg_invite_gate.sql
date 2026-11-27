-- htg.chat is invite-only. New accounts need a valid code before placement; everyone
-- who already had an account keeps access. While `invite_demo_code` is set, that is
-- the only valid code (it stands in for the official account's invite).

alter table public.profiles add column access_granted_at timestamptz;
update public.profiles set access_granted_at = coalesce(created_at, now());

insert into app.settings (key, value) values ('invite_demo_code', '"DEMOHTG"')
on conflict (key) do update set value = excluded.value, updated_at = now();

-- Who a code belongs to, or null if it isn't valid right now.
create or replace function app.invite_inviter(p_code text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  clean text := upper(btrim(coalesce(p_code, '')));
  demo text := nullif(upper(btrim(coalesce(app.setting_text('invite_demo_code'), ''))), '');
  who uuid;
begin
  if clean = '' then
    return null;
  end if;
  if demo is not null then
    if clean <> demo then
      return null;
    end if;
    return coalesce(
      app.official_user_id(),
      (select id from public.profiles where is_admin and banned_at is null order by created_at limit 1)
    );
  end if;
  select c.user_id into who
  from public.invite_codes c
  join public.profiles p on p.id = c.user_id
  where c.code = clean and p.banned_at is null;
  return who;
end;
$$;

-- Asked before sign-in: who invited you. Exact MRR only if the inviter shares it.
create or replace function public.invite_code_status(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  who uuid := app.invite_inviter(p_code);
begin
  if who is null then
    return jsonb_build_object('valid', false, 'inviter', null);
  end if;
  return jsonb_build_object(
    'valid', true,
    'credits', app.setting_int('invite_peek_credits'),
    'inviter', app.public_author(who) || jsonb_build_object(
      'verified', exists (select 1 from public.revenue_connections rc where rc.user_id = who and rc.status = 'verified'),
      'group_label', (select app.group_label(app.primary_group(who))),
      'member_since', (select created_at from public.profiles where id = who)
    )
  );
end;
$$;

-- Stores the code someone arrived with and opens the app to them. Credits are
-- granted later, when they are placed and subscribed (app.grant_invite_credits).
create or replace function public.redeem_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  inviter uuid := app.invite_inviter(p_code);
  v_code text;
begin
  if me is null then
    return jsonb_build_object('status', 'error', 'reason', 'not_signed_in');
  end if;
  if inviter is null then
    return jsonb_build_object('status', 'error', 'reason', 'unknown_code');
  end if;

  update public.profiles set access_granted_at = coalesce(access_granted_at, now()) where id = me;

  if inviter = me then
    return jsonb_build_object('status', 'ok');
  end if;
  select code into v_code from public.invite_codes where user_id = inviter;
  if v_code is not null then
    insert into public.invite_redemptions (code, inviter_id, invitee_id)
    values (v_code, inviter, me)
    on conflict (invitee_id) do nothing;
  end if;

  return jsonb_build_object('status', 'ok');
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

revoke all on function app.invite_inviter(text) from public, anon, authenticated;
revoke all on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;
grant execute on function public.invite_code_status(text) to anon, authenticated;
