-- htg.chat: group notification modes, question drops for every group, invite-used
-- push, and Jaryd's welcome DM three minutes after sign-up (D46).

/* ---------------------------------------------------------------- */
/* Streaming vs digest, per membership                              */
/* ---------------------------------------------------------------- */

alter table public.memberships
  add column if not exists notify_mode text check (notify_mode in ('stream', 'digest')),
  add column if not exists last_digest_at timestamptz;

-- Small rooms stream; from 6 founders up, a digest.
create or replace function app.group_notify_default(p_group uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when (select count(*) from public.memberships where group_id = p_group and left_at is null) < 6 then 'stream'
    else 'digest'
  end;
$$;

create or replace function app.group_notify_mode(p_user uuid, p_group uuid)
returns text
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(
    (select notify_mode from public.memberships where user_id = p_user and group_id = p_group),
    app.group_notify_default(p_group)
  );
$$;

create or replace function public.group_notify(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  m public.memberships;
begin
  select * into m from public.memberships where user_id = me and group_id = p_group and left_at is null;
  if m.user_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'mode', app.group_notify_mode(me, p_group),
    'recommended', app.group_notify_default(p_group),
    'chosen', m.notify_mode is not null,
    'muted', m.muted
  );
end;
$$;

create or replace function public.set_group_notify(p_group uuid, p_mode text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if p_mode not in ('stream', 'digest') then
    raise exception 'bad_mode' using errcode = '22023';
  end if;
  update public.memberships set notify_mode = p_mode
  where user_id = auth.uid() and group_id = p_group and left_at is null;
  if not found then
    raise exception 'not_member' using errcode = '42501';
  end if;
end;
$$;

/* ---------------------------------------------------------------- */
/* Streaming pushes: answers, main chat, polls (today only)         */
/* ---------------------------------------------------------------- */

-- Content only reaches people who can read the day (answer-to-unlock).
create or replace function app.stream_group_push(p_msg public.messages, p_poll boolean)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r record;
  v_sender text;
  v_label text;
  v_body text;
  v_open text;
begin
  if p_msg.hidden_at is not null or p_msg.deleted_at is not null
    or p_msg.day_question_id is distinct from app.today_question(p_msg.group_id) then
    return;
  end if;

  select coalesce(nullif(split_part(name, ' ', 1), ''), 'Someone') into v_sender
  from public.profiles where id = p_msg.author_id;
  v_label := app.group_label(p_msg.group_id);
  v_open := coalesce(nullif(left(p_msg.body, 140), ''), 'Sent an attachment');

  for r in
    select m.user_id
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.group_id = p_msg.group_id
      and m.left_at is null
      and not m.muted
      and m.user_id <> p_msg.author_id
      and p.banned_at is null
      and not app.is_blocked_pair(m.user_id, p_msg.author_id)
      and app.can_post(m.user_id, p_msg.group_id)
      and (p_poll or app.group_notify_mode(m.user_id, p_msg.group_id) = 'stream')
  loop
    if app.can_read_day(r.user_id, p_msg.day_question_id) then
      v_body := case when p_poll then 'Poll: ' || v_open else v_open end;
    else
      v_body := case
        when p_poll then 'Started a poll. Answer today''s question to vote.'
        when p_msg.kind = 'answer' then 'Answered today''s question. Answer yours to see it.'
        else 'New message. Answer today''s question to read the chat.'
      end;
    end if;
    perform app.enqueue_push(
      r.user_id,
      case when p_poll then 'group_poll' else 'group_activity' end,
      'group:' || p_msg.group_id,
      v_sender || ' · ' || v_label,
      v_body,
      '/group/' || p_msg.group_id
    );
  end loop;
end;
$$;

create or replace function app.on_message_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  parent_author uuid;
  sender text;
begin
  -- Copies (group splits) keep their original time; they never push.
  if new.created_at < now() - interval '1 minute' then
    return new;
  end if;

  if new.kind in ('answer', 'chat') then
    perform app.stream_group_push(new, false);
    return new;
  end if;

  if new.kind <> 'thread_reply' then
    return new;
  end if;
  select author_id into parent_author from public.messages where id = new.parent_id;
  if not app.push_allowed(parent_author, new.author_id, new.group_id) then
    return new;
  end if;
  select coalesce(nullif(name, ''), 'Someone') into sender from public.profiles where id = new.author_id;
  perform app.enqueue_push(
    parent_author, 'reply', 'reply:' || new.parent_id,
    sender || ' replied to you', left(new.body, 140),
    '/group/' || new.group_id || '/thread/' || new.parent_id
  );
  return new;
end;
$$;

-- Polls stream to everyone in the group, digest or not. Same collapse key as
-- the message push above, so stream members get one notification, not two.
create or replace function app.on_poll_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  m public.messages;
begin
  select * into m from public.messages where id = new.message_id;
  if m.id is not null then
    perform app.stream_group_push(m, true);
  end if;
  return new;
end;
$$;

drop trigger if exists polls_push on public.polls;
create trigger polls_push
  after insert on public.polls
  for each row execute function app.on_poll_push();

/* ---------------------------------------------------------------- */
/* Digest: at most every 3 hours, 09:00–20:59 local                 */
/* ---------------------------------------------------------------- */

-- Sends once there are 3+ new items, or 1+ that has waited 2 hours.
create or replace function app.push_group_digests()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r record;
  s record;
  n integer := 0;
  v_who text;
  v_what text;
begin
  for r in
    select m.user_id, m.group_id, greatest(
      coalesce(m.last_read_at, '-infinity'::timestamptz),
      coalesce(m.last_digest_at, '-infinity'::timestamptz),
      now() - interval '24 hours'
    ) as since
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    join public.groups g on g.id = m.group_id and g.status = 'active'
    where m.left_at is null
      and not m.muted
      and p.banned_at is null
      and p.onboarded_at is not null
      and (m.last_digest_at is null or m.last_digest_at < now() - interval '3 hours')
      and extract(hour from now() at time zone app.safe_tz(p.timezone)) between 9 and 20
      and app.group_notify_mode(m.user_id, m.group_id) = 'digest'
      and app.can_post(m.user_id, m.group_id)
  loop
    select
      count(*) filter (where x.kind = 'answer') as answers,
      count(*) filter (where x.kind = 'chat') as chats,
      min(x.created_at) as oldest,
      array_agg(distinct coalesce(nullif(split_part(a.name, ' ', 1), ''), 'Someone')) as names
    into s
    from public.messages x
    join public.profiles a on a.id = x.author_id
    where x.group_id = r.group_id
      and x.kind in ('answer', 'chat')
      and x.author_id <> r.user_id
      and x.hidden_at is null
      and x.deleted_at is null
      and x.created_at > r.since
      and a.banned_at is null
      and not app.is_blocked_pair(r.user_id, x.author_id);

    if s.answers + s.chats = 0
      or (s.answers + s.chats < 3 and s.oldest > now() - interval '2 hours') then
      continue;
    end if;

    v_who := case
      when cardinality(s.names) = 1 then s.names[1]
      when cardinality(s.names) = 2 then s.names[1] || ' and ' || s.names[2]
      else s.names[1] || ', ' || s.names[2] || ' and ' || (cardinality(s.names) - 2) || ' more'
    end;
    v_what := concat_ws(' and ',
      case when s.answers > 0 then s.answers || case when s.answers = 1 then ' new answer' else ' new answers' end end,
      case when s.chats > 0 then s.chats || case when s.chats = 1 then ' message' else ' messages' end end
    );

    perform app.enqueue_push(
      r.user_id, 'group_digest', 'digest:' || r.group_id,
      app.group_label(r.group_id),
      v_what || ' from ' || v_who,
      '/group/' || r.group_id
    );
    update public.memberships set last_digest_at = now() where user_id = r.user_id and group_id = r.group_id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* Question drop: every group you're in, not only the primary       */
/* ---------------------------------------------------------------- */

create or replace function app.push_question_drops()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select p.id as user_id, m.group_id, dq.id as day_id, dq.text,
      (select count(*) from public.memberships x where x.user_id = p.id and x.left_at is null) as groups
    from public.profiles p
    join public.memberships m on m.user_id = p.id and m.left_at is null and not m.muted
    join public.groups g on g.id = m.group_id and g.status = 'active'
    join public.daily_questions dq on dq.group_id = g.id and dq.question_date = app.group_today(g.id)
    where p.banned_at is null
      and p.onboarded_at is not null
      and extract(hour from now() at time zone app.safe_tz(p.timezone)) between 8 and 11
      and app.can_post(p.id, g.id)
      and not app.has_answered(p.id, dq.id)
      and not exists (
        select 1 from app.push_outbox o
        where o.user_id = p.id and o.event = 'question_drop' and o.collapse_id = 'drop:' || dq.id
      )
  loop
    perform app.enqueue_push(
      r.user_id, 'question_drop', 'drop:' || r.day_id,
      case when r.groups > 1 then 'Today''s question · ' || app.group_label(r.group_id) else 'Today''s question' end,
      r.text, '/group/' || r.group_id
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* Invite used: tell the inviter the moment their code is redeemed  */
/* ---------------------------------------------------------------- */

create or replace function app.on_invite_redeemed_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_name text;
begin
  select coalesce(nullif(split_part(name, ' ', 1), ''), 'A founder') into v_name
  from public.profiles where id = new.invitee_id;
  perform app.enqueue_push(
    new.inviter_id, 'invite_used', 'invite-used:' || new.id,
    v_name || ' used your invite',
    'They''re joining htg.chat now. You both get +' || coalesce(app.setting_int('invite_peek_credits'), 3)
      || ' peeks once they''re in their group.',
    '/invite'
  );
  return new;
end;
$$;

drop trigger if exists invite_redemptions_push on public.invite_redemptions;
create trigger invite_redemptions_push
  after insert on public.invite_redemptions
  for each row execute function app.on_invite_redeemed_push();

/* ---------------------------------------------------------------- */
/* Jaryd's welcome DM: 3 minutes after sign-up                      */
/* ---------------------------------------------------------------- */

create table if not exists app.pending_welcomes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  thread_id uuid not null references public.dm_threads (id) on delete cascade,
  due_at timestamptz not null
);
revoke all on app.pending_welcomes from anon, authenticated;

-- The thread exists from sign-up but stays hidden and empty until delivery.
create or replace function app.ensure_official_thread(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  official uuid := app.official_user_id();
  a uuid;
  b uuid;
  thread uuid;
begin
  if official is null or official = p_user then
    return null;
  end if;

  a := least(official, p_user);
  b := greatest(official, p_user);

  select id into thread from public.dm_threads where user_a = a and user_b = b;
  if thread is not null then
    return thread;
  end if;

  insert into public.dm_threads (user_a, user_b, is_official, status, created_by)
  values (a, b, true, 'active', official)
  returning id into thread;

  insert into public.dm_participants (thread_id, user_id, accepted_at, hidden)
  values (thread, official, now(), false), (thread, p_user, now(), true);

  insert into app.pending_welcomes (user_id, thread_id, due_at)
  values (p_user, thread, now() + interval '3 minutes')
  on conflict (user_id) do nothing;
  return thread;
end;
$$;

-- Messages go in one second apart; one push carries the first line.
create or replace function app.deliver_welcome(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  w app.pending_welcomes;
  official uuid := app.official_user_id();
  line text;
  first_line text;
  n integer := 0;
begin
  delete from app.pending_welcomes where user_id = p_user returning * into w;
  if w.user_id is null or official is null then
    return;
  end if;

  for line in select jsonb_array_elements_text(s.value) from app.settings s where s.key = 'welcome_messages' loop
    insert into public.dm_messages (thread_id, sender_id, body, created_at)
    values (w.thread_id, official, line, now() + make_interval(secs => n));
    first_line := coalesce(first_line, line);
    n := n + 1;
  end loop;

  update public.dm_threads set last_message_at = now() + make_interval(secs => greatest(n - 1, 0)) where id = w.thread_id;
  update public.dm_participants set hidden = false where thread_id = w.thread_id and user_id = p_user;

  if first_line is not null then
    perform app.enqueue_push(
      p_user, 'dm', 'dm:' || w.thread_id,
      coalesce((select nullif(name, '') from public.profiles where id = official), 'Jaryd'),
      left(first_line, 140),
      '/dm/' || w.thread_id
    );
  end if;
end;
$$;

create or replace function app.deliver_due_welcomes()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  u uuid;
  n integer := 0;
begin
  for u in select user_id from app.pending_welcomes where due_at <= now() order by due_at limit 200 loop
    perform app.deliver_welcome(u);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- Opening the Jaryd DM early ("Message Jaryd") delivers straight away.
create or replace function public.open_jaryd_dm()
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  t uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  t := app.ensure_official_thread(auth.uid());
  if t is not null then
    perform app.deliver_welcome(auth.uid());
    update public.dm_participants set hidden = false where thread_id = t and user_id = auth.uid();
  end if;
  return t;
end;
$$;

/* ---------------------------------------------------------------- */
/* Grants + schedules                                               */
/* ---------------------------------------------------------------- */

revoke all on function
  app.group_notify_default(uuid), app.group_notify_mode(uuid, uuid),
  app.stream_group_push(public.messages, boolean), app.on_message_push(), app.on_poll_push(),
  app.push_group_digests(), app.push_question_drops(), app.on_invite_redeemed_push(),
  app.ensure_official_thread(uuid), app.deliver_welcome(uuid), app.deliver_due_welcomes()
from public, anon, authenticated;

revoke all on function public.group_notify(uuid), public.set_group_notify(uuid, text) from public, anon;
grant execute on function public.group_notify(uuid), public.set_group_notify(uuid, text) to authenticated;
revoke execute on function public.open_jaryd_dm() from public, anon;
grant execute on function public.open_jaryd_dm() to authenticated;

do $$
begin
  perform cron.unschedule('htg-group-digests');
exception when others then null;
end $$;

do $$
begin
  perform cron.unschedule('htg-welcome-dms');
exception when others then null;
end $$;

do $$
begin
  perform cron.schedule('htg-group-digests', '*/30 * * * *', $cron$select app.push_group_digests()$cron$);
  perform cron.schedule('htg-welcome-dms', '* * * * *', $cron$select app.deliver_due_welcomes()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;
