-- Phase 5 wrap-up: [R11] eavesdropping mode, eavesdropped groups in Chats,
-- eavesdrop alerts (first 5 answers a day, batched into one push) and the
-- "Add to my Summary" switch (eavesdrops.in_tldr) honoured by TLDR.

/* ---------------------------------------------------------------- */
/* Entitlements                                                     */
/* ---------------------------------------------------------------- */

-- What the client renders for plan + peeks (Settings, [P1] copy). Same numbers as me().entitlements.
create or replace function public.my_entitlements()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  v_plan := app.user_plan(me);
  return (public.me() -> 'entitlements') || jsonb_build_object(
    'plan', v_plan,
    'peeks_left', app.peeks_left(me),
    'eavesdrops', (select count(*) from public.eavesdrops e where e.user_id = me)
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* Eavesdrop settings + list                                        */
/* ---------------------------------------------------------------- */

create or replace function public.update_eavesdrop(p_group uuid, p_alerts boolean default null, p_in_tldr boolean default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  e public.eavesdrops;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.eavesdrops
  set alerts = coalesce(p_alerts, alerts),
      in_tldr = coalesce(p_in_tldr, in_tldr)
  where user_id = me and group_id = p_group
  returning * into e;
  if not found then
    raise exception 'not_eavesdropping' using errcode = 'P0001';
  end if;
  return jsonb_build_object('alerts', e.alerts, 'in_tldr', e.in_tldr, 'since', e.created_at);
end;
$$;

-- [R3] Eavesdropped groups for the Chats list (pink rows) and the [R11] switches.
-- Lapsed Ultimate keeps the rows (so they can stop) but `active` goes false.
create or replace function public.my_eavesdrops()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'group_id', g.id,
      'label', app.group_label(g.id),
      'alerts', e.alerts,
      'in_tldr', e.in_tldr,
      'since', e.created_at,
      'active', app.can_eavesdrop(me, g.id),
      'member_count', (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null),
      'today', (
        select jsonb_build_object(
          'text', dq.text,
          'answers', (select count(*) from public.messages m where m.day_question_id = dq.id and m.kind = 'answer' and m.hidden_at is null and m.deleted_at is null)
        )
        from public.daily_questions dq
        where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
      ),
      'last_at', (
        select max(m.created_at) from public.messages m
        where m.group_id = g.id and m.kind in ('answer', 'chat') and m.hidden_at is null
      ),
      'faces', app.group_faces(g.id, 3)
    ) order by e.created_at desc)
    from public.eavesdrops e
    join public.groups g on g.id = e.group_id and g.status = 'active'
    where e.user_id = me
  ), '[]'::jsonb);
end;
$$;

/* ---------------------------------------------------------------- */
/* TLDR honours "Add to my Summary"                                 */
/* ---------------------------------------------------------------- */

create or replace function app.tldr_days(p_user uuid, p_since date)
returns table (day_id uuid, group_id uuid, question text, question_date date, above integer, readable boolean, mine boolean, eavesdropped boolean)
language sql
stable
security definer
set search_path = public, app
as $$
  select
    dq.id,
    dq.group_id,
    dq.text,
    dq.question_date,
    coalesce(app.bands_above(p_user, dq.group_id), 0),
    app.can_read_day(p_user, dq.id),
    app.is_member(p_user, dq.group_id) or app.was_moved_from(p_user, dq.group_id),
    exists (select 1 from public.eavesdrops e where e.user_id = p_user and e.group_id = dq.group_id and e.in_tldr)
  from public.daily_questions dq
  join public.groups g on g.id = dq.group_id and g.status = 'active'
  where dq.question_date <= app.group_today(dq.group_id)
    and (p_since is null or dq.question_date >= p_since)
    and (
      app.is_member(p_user, g.id)
      or app.was_moved_from(p_user, g.id)
      or coalesce(app.bands_above(p_user, g.id), 0) > 0
    );
$$;

/* ---------------------------------------------------------------- */
/* Eavesdrop alerts (plan §9: first 5 answers a day, batched)       */
/* ---------------------------------------------------------------- */

create or replace function app.on_answer_eavesdrop_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  n integer;
  v_label text;
  v_question text;
  r record;
begin
  if new.kind <> 'answer' then
    return new;
  end if;
  select count(*) into n from public.messages
  where day_question_id = new.day_question_id and kind = 'answer' and hidden_at is null;
  if n > 5 then
    return new;
  end if;
  v_label := app.group_label(new.group_id);
  select text into v_question from public.daily_questions where id = new.day_question_id;

  for r in
    select e.user_id from public.eavesdrops e
    where e.group_id = new.group_id and e.alerts
      and e.user_id is distinct from new.author_id
      and app.can_eavesdrop(e.user_id, new.group_id)
      and not app.is_blocked_pair(e.user_id, new.author_id)
  loop
    perform app.enqueue_push(
      r.user_id, 'eavesdrop', 'eavesdrop:' || new.day_question_id,
      v_label || ' is answering',
      n || case when n = 1 then ' answer to “' else ' answers to “' end || left(v_question, 90) || '”',
      '/group/' || new.group_id
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists messages_eavesdrop_push on public.messages;
create trigger messages_eavesdrop_push
  after insert on public.messages
  for each row execute function app.on_answer_eavesdrop_push();

revoke execute on function public.my_entitlements() from public, anon;
revoke execute on function public.update_eavesdrop(uuid, boolean, boolean) from public, anon;
revoke execute on function public.my_eavesdrops() from public, anon;
grant execute on function public.my_entitlements() to authenticated;
grant execute on function public.update_eavesdrop(uuid, boolean, boolean) to authenticated;
grant execute on function public.my_eavesdrops() to authenticated;
revoke execute on function app.on_answer_eavesdrop_push() from public, anon, authenticated;
