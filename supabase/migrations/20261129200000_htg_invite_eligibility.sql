-- D41: only placed, paying members can invite with their personal code (DEMOHTG unaffected),
-- and both sides of a converted invite get `invite_peek_credits` peeks.

-- Why someone can't invite yet, or null when they can.
create or replace function app.invite_blocker(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public, app
as $$
  select case
    when not exists (select 1 from public.memberships where user_id = p_user and is_primary) then 'not_placed'
    when app.user_plan(p_user) = 'none' then 'no_plan'
  end;
$$;

create or replace function app.invite_inviter(p_code text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  raw text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  demo text := nullif(regexp_replace(upper(coalesce(app.setting_text('invite_demo_code'), '')), '[^A-Z0-9]', '', 'g'), '');
  who uuid;
begin
  if raw = '' then
    return null;
  end if;
  if demo is not null and raw = demo then
    return coalesce(
      app.official_user_id(),
      (select id from public.profiles where is_admin and banned_at is null order by created_at limit 1)
    );
  end if;
  select c.user_id into who
  from public.invite_codes c
  join public.profiles p on p.id = c.user_id
  where c.code = app.normalize_invite_code(p_code)
    and p.banned_at is null
    and app.invite_blocker(c.user_id) is null;
  return who;
end;
$$;

-- Same moment for both: the invitee is placed and subscribed, so the peeks are usable straight away.
create or replace function app.grant_invite_credits(p_invitee uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r public.invite_redemptions;
  v_credits integer := coalesce(app.setting_int('invite_peek_credits'), 3);
  v_name text;
begin
  select * into r from public.invite_redemptions where invitee_id = p_invitee and joined_at is null for update;
  if r.id is null
    or app.user_plan(p_invitee) = 'none'
    or not exists (select 1 from public.memberships where user_id = p_invitee and is_primary) then
    return;
  end if;

  update public.invite_redemptions set joined_at = now(), credits_granted = v_credits where id = r.id;
  insert into public.peek_credit_ledger (user_id, delta, reason, invite_redemption_id)
  values (r.inviter_id, v_credits, 'invite', r.id), (p_invitee, v_credits, 'invite', r.id);

  v_name := coalesce(nullif(split_part((select name from public.profiles where id = p_invitee), ' ', 1), ''), 'A founder you invited');
  perform app.enqueue_push(
    r.inviter_id, 'invite_joined', 'invite:' || r.id,
    v_name || ' joined htg.chat',
    '+' || v_credits || ' peeks for you. Use them on any group above.',
    '/invite'
  );
end;
$$;

-- Earlier converted invites: the invitee gets their share too (once).
insert into public.peek_credit_ledger (user_id, delta, reason, invite_redemption_id)
select r.invitee_id, r.credits_granted, 'invite', r.id
from public.invite_redemptions r
where r.joined_at is not null and r.credits_granted > 0
  and not exists (
    select 1 from public.peek_credit_ledger l
    where l.user_id = r.invitee_id and l.invite_redemption_id = r.id
  );

-- [C5] Your code once you can invite, why not otherwise, credits earned and who came in.
create or replace function public.my_invites()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'code', case when app.invite_blocker(auth.uid()) is null
      then (select code from public.invite_codes where user_id = auth.uid()) end,
    'blocker', app.invite_blocker(auth.uid()),
    'credits_per_join', coalesce(app.setting_int('invite_peek_credits'), 3),
    'credits_earned', (select coalesce(sum(credits_granted), 0) from public.invite_redemptions where inviter_id = auth.uid()),
    'credits_left', app.peek_credits(auth.uid()),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'avatar_path', p.avatar_path,
        'product_name', pr.name,
        'band_label', case when r.joined_at is not null then b.label end,
        'joined_at', r.joined_at, 'redeemed_at', r.redeemed_at
      ) order by r.joined_at desc nulls last, r.redeemed_at desc)
      from public.invite_redemptions r
      join public.profiles p on p.id = r.invitee_id
      left join public.products pr on pr.user_id = p.id
      left join public.revenue_connections rc on rc.user_id = p.id and rc.status = 'verified'
      left join public.bands b on b.id = rc.band_id
      where r.inviter_id = auth.uid() and p.banned_at is null
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

revoke all on function app.invite_blocker(uuid), app.invite_inviter(text), app.grant_invite_credits(uuid) from public, anon, authenticated;
revoke all on function public.my_invites() from public, anon;
grant execute on function public.my_invites() to authenticated;
