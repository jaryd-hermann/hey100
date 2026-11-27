-- Plan §4.8 / D6: an invite converts when the invitee is placed and has a plan; the inviter
-- then gets `invite_peek_credits` peek credits (any band, no cap, never expire).
-- [C4]: share pages for your own answers only (answer_shares backs /a/[id]).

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
  values (r.inviter_id, v_credits, 'invite', r.id);

  v_name := coalesce(nullif(split_part((select name from public.profiles where id = p_invitee), ' ', 1), ''), 'A founder you invited');
  perform app.enqueue_push(
    r.inviter_id, 'invite_joined', 'invite:' || r.id,
    v_name || ' joined htg.chat',
    '+' || v_credits || ' peeks for you. Use them on any group above.',
    '/invite'
  );
end;
$$;

create or replace function app.on_invitee_progress()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.grant_invite_credits(new.user_id);
  return null;
end;
$$;

create or replace function app.on_invitee_plan()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if new.plan is distinct from old.plan or new.plan_expires_at is distinct from old.plan_expires_at then
    perform app.grant_invite_credits(new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists memberships_invite_credits on public.memberships;
create trigger memberships_invite_credits
  after insert on public.memberships
  for each row when (new.is_primary)
  execute function app.on_invitee_progress();

drop trigger if exists profiles_invite_credits on public.profiles;
create trigger profiles_invite_credits
  after update of plan, plan_expires_at on public.profiles
  for each row execute function app.on_invitee_plan();

-- [C5] Your code (or the demo code while D31's gate is on), credits earned and who came in.
create or replace function public.my_invites()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'code', coalesce(
      nullif(upper(btrim(coalesce(app.setting_text('invite_demo_code'), ''))), ''),
      (select code from public.invite_codes where user_id = auth.uid())
    ),
    'demo', nullif(btrim(coalesce(app.setting_text('invite_demo_code'), '')), '') is not null,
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

/* ---------------------------------------------------------------- */
/* [C4] Share pages                                                 */
/* ---------------------------------------------------------------- */

-- Only your own live answer. Reuses the share row for the same answer + identity choice.
create or replace function public.create_answer_share(p_message uuid, p_show_identity boolean default true)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_id uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.messages
    where id = p_message and author_id = me and kind = 'answer' and deleted_at is null and hidden_at is null
  ) then
    raise exception 'not_yours' using errcode = '42501';
  end if;

  select id into v_id from public.answer_shares
  where message_id = p_message and user_id = me and show_identity = coalesce(p_show_identity, true);
  if v_id is null then
    insert into public.answer_shares (message_id, user_id, show_identity)
    values (p_message, me, coalesce(p_show_identity, true))
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- Public (anon): the card for /a/[id]. Band label, never MRR; name + product only if chosen.
-- A deleted, hidden or banned author's answer stops rendering.
create or replace function public.answer_share(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'id', s.id,
    'band_label', b.label,
    'question', dq.text,
    'body', m.body,
    'name', case when s.show_identity then split_part(p.name, ' ', 1) end,
    'product_name', case when s.show_identity then pr.name end,
    'created_at', m.created_at
  )
  from public.answer_shares s
  join public.messages m on m.id = s.message_id
  join public.daily_questions dq on dq.id = m.day_question_id
  join public.groups g on g.id = m.group_id
  join public.bands b on b.id = g.band_id
  join public.profiles p on p.id = s.user_id
  left join public.products pr on pr.user_id = p.id
  where s.id = p_id
    and m.author_id = s.user_id
    and m.deleted_at is null and m.hidden_at is null
    and p.banned_at is null;
$$;

revoke all on function app.grant_invite_credits(uuid), app.on_invitee_progress(), app.on_invitee_plan() from public, anon, authenticated;
revoke all on function public.my_invites(), public.create_answer_share(uuid, boolean), public.answer_share(uuid) from public, anon;
grant execute on function public.my_invites(), public.create_answer_share(uuid, boolean) to authenticated;
grant execute on function public.answer_share(uuid) to anon, authenticated;
