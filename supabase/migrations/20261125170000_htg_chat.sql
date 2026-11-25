-- htg.chat Phase 3: group chat write paths (plan §5 RPCs), the content filter,
-- a starter question bank so every group has a question each day until the
-- Phase 4 engine lands, and pushes for replies and reactions.

/* ---------------------------------------------------------------- */
/* Content filter (port of src/lib/contentFilter.ts)                */
/* ---------------------------------------------------------------- */

create or replace function app.blocked_phrase(p_text text)
returns text
language sql
immutable
set search_path = public
as $$
  select phrase
  from unnest(array[
    'child porn', 'childporn', 'csam', 'nigger', 'faggot', 'rape me', 'kill yourself', 'kys'
  ]) as phrase
  where position(phrase in lower(coalesce(p_text, ''))) > 0
  limit 1;
$$;

create or replace function app.assert_clean(p_text text)
returns void
language plpgsql
immutable
set search_path = public, app
as $$
begin
  if app.blocked_phrase(p_text) is not null then
    raise exception 'blocked_content' using errcode = 'P0001';
  end if;
end;
$$;

/* ---------------------------------------------------------------- */
/* Today's question (stand-in until rollover_questions, Phase 4)     */
/* ---------------------------------------------------------------- */

insert into public.question_bank (text, theme) values
  ('When did you hire your first person, and what did they do?', 'hiring'),
  ('What was the last price change you made, and what happened?', 'pricing'),
  ('Which channel brought your last 10 customers?', 'channels'),
  ('What is one thing you stopped doing that you thought mattered?', 'product'),
  ('What made your last churned customer leave?', 'retention'),
  ('Which tool do you pay for that you would keep if you had to cut everything else?', 'tooling'),
  ('What did you ship this week that nobody asked for?', 'product'),
  ('How do you decide what to build next?', 'product'),
  ('What would you do differently if you started this product today?', 'product'),
  ('What is the most effective email you send to new users?', 'retention'),
  ('How many hours a week do you actually work on growth?', 'burnout'),
  ('What part of the business do you avoid, and why?', 'burnout'),
  ('Annual plans: do you offer them, and what discount works?', 'pricing'),
  ('What is the one metric you check every morning?', 'ops'),
  ('Have you taken outside money, or would you? Why?', 'fundraising'),
  ('What is your support setup, and how long does it take you each day?', 'ops'),
  ('Which piece of AI tooling actually saves you time?', 'tooling'),
  ('What is the best piece of feedback a customer gave you this month?', 'product'),
  ('Where do your best users hang out online?', 'channels'),
  ('What did your first $1k month teach you?', 'pricing')
on conflict (text) do nothing;

-- Publishes today's question for a group if it doesn't have one: a bank
-- question matching the group that it hasn't used in 90 days.
create or replace function app.ensure_today_question(p_group uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g public.groups;
  d date;
  q uuid;
  pick public.question_bank;
begin
  select * into g from public.groups where id = p_group and status = 'active';
  if not found then
    return null;
  end if;
  d := app.group_today(p_group);

  select id into q from public.daily_questions where group_id = p_group and question_date = d;
  if q is not null then
    return q;
  end if;

  select qb.* into pick
  from public.question_bank qb
  where qb.active
    and (qb.categories is null or g.category is null or g.category = any (qb.categories))
    and (qb.min_band is null or app.band_rank(g.band_id) >= app.band_rank(qb.min_band))
    and (qb.max_band is null or app.band_rank(g.band_id) <= app.band_rank(qb.max_band))
    and not exists (
      select 1 from public.daily_questions x
      where x.group_id = p_group and x.text = qb.text and x.question_date > d - 90
    )
  order by qb.used_count, random()
  limit 1;

  insert into public.daily_questions (group_id, question_date, text, theme, source)
  values (
    p_group,
    d,
    coalesce(pick.text, 'What was the best decision you made for your business this week?'),
    coalesce(pick.theme, 'product'),
    'bank'
  )
  on conflict (group_id, question_date) do nothing
  returning id into q;

  if q is null then
    select id into q from public.daily_questions where group_id = p_group and question_date = d;
  elsif pick.id is not null then
    update public.question_bank set used_count = used_count + 1 where id = pick.id;
  end if;

  return q;
end;
$$;

create or replace function app.publish_due_questions()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g uuid;
  n integer := 0;
begin
  for g in select id from public.groups where status = 'active' loop
    if app.today_question(g) is null then
      perform app.ensure_today_question(g);
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

do $$
begin
  perform cron.unschedule('htg-publish-questions');
exception when others then null;
end $$;

do $$
begin
  perform cron.schedule('htg-publish-questions', '*/5 * * * *', $cron$select app.publish_due_questions()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

/* ---------------------------------------------------------------- */
/* Reading a group                                                  */
/* ---------------------------------------------------------------- */

-- Header, pinned question and the caller's mode for [G1]/[G2]/[P1].
create or replace function public.group_state(p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  day uuid;
  mem public.memberships;
  result jsonb;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  day := app.ensure_today_question(p_group);
  select * into mem from public.memberships where user_id = me and group_id = p_group;

  select jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'category', g.category,
    'member_count', coalesce(s.member_count, 0),
    'combined_mrr_cents', coalesce(s.combined_mrr_cents, 0),
    'answers_today', coalesce(s.answers_today, 0),
    'peeks_today', coalesce(s.peeks_today, 0),
    'today', (
      select jsonb_build_object(
        'id', dq.id,
        'date', dq.question_date,
        'text', dq.text,
        'asked_by', (select nullif(name, '') from public.profiles where id = dq.asked_by_user_id)
      )
      from public.daily_questions dq where dq.id = day
    ),
    'is_member', app.is_member(me, g.id),
    'can_post', app.can_post(me, g.id),
    'answered_today', app.has_answered(me, day),
    'can_read_today', app.can_read_day(me, day),
    'bands_above', app.bands_above(me, g.id),
    'is_primary', coalesce(mem.is_primary and mem.left_at is null, false),
    'muted', coalesce(mem.muted, false),
    'last_read_at', mem.last_read_at
  ) into result
  from public.groups g
  left join public.group_stats s on s.group_id = g.id
  where g.id = p_group;

  return result;
end;
$$;

-- Days for the continuous scroll-back, newest first. Locked days come back
-- with counts only; their messages stay behind RLS.
create or replace function public.group_days(p_group uuid, p_before date default null, p_limit integer default 7)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(day order by (day ->> 'date') desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', dq.id,
      'date', dq.question_date,
      'text', dq.text,
      'theme', dq.theme,
      'asked_by', (select nullif(name, '') from public.profiles where id = dq.asked_by_user_id),
      'answered', app.has_answered(auth.uid(), dq.id),
      'readable', app.can_read_day(auth.uid(), dq.id),
      'answers', (select count(*) from public.messages m where m.day_question_id = dq.id and m.kind = 'answer' and m.hidden_at is null),
      'replies', (select count(*) from public.messages m where m.day_question_id = dq.id and m.kind in ('chat', 'thread_reply') and m.hidden_at is null)
    ) as day
    from public.daily_questions dq
    where dq.group_id = p_group
      and dq.question_date <= app.group_today(p_group)
      and (p_before is null or dq.question_date < p_before)
      and (app.is_member(auth.uid(), p_group) or app.was_moved_from(auth.uid(), p_group) or coalesce(app.bands_above(auth.uid(), p_group), 0) > 0)
    order by dq.question_date desc
    limit least(greatest(coalesce(p_limit, 7), 1), 30)
  ) days;
$$;

/* ---------------------------------------------------------------- */
/* Writing                                                          */
/* ---------------------------------------------------------------- */

-- Media rows for a new message. Paths must sit in {group}/{user}/ (the
-- storage policy already requires that for uploads).
create or replace function app.attach_media(p_message uuid, p_group uuid, p_user uuid, p_media jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  i integer := 0;
begin
  if p_media is null or jsonb_typeof(p_media) <> 'array' then
    return;
  end if;
  if jsonb_array_length(p_media) > 4 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;

  for item in select * from jsonb_array_elements(p_media) loop
    if (item ->> 'path') is null or (item ->> 'path') not like p_group::text || '/' || p_user::text || '/%' then
      raise exception 'bad_media_path' using errcode = 'P0001';
    end if;
    insert into public.message_media (message_id, path, mime, width, height, sort)
    values (
      p_message,
      item ->> 'path',
      coalesce(item ->> 'mime', 'image/jpeg'),
      (item ->> 'width')::integer,
      (item ->> 'height')::integer,
      i
    );
    i := i + 1;
  end loop;
end;
$$;

-- [G1] Answer to unlock. Past days post as "answered late" and don't notify.
create or replace function public.post_answer(p_day uuid, p_body text, p_media jsonb default '[]'::jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  d public.daily_questions;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  select * into d from public.daily_questions where daily_questions.id = p_day;
  if not found then
    raise exception 'day_not_found' using errcode = 'P0001';
  end if;
  if not app.can_post(me, d.group_id) then
    raise exception 'cannot_post' using errcode = '42501';
  end if;
  if d.question_date > app.group_today(d.group_id) then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  if app.has_answered(me, p_day) then
    raise exception 'already_answered' using errcode = 'P0001';
  end if;
  if v_body = '' and coalesce(jsonb_array_length(p_media), 0) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  insert into public.messages (group_id, author_id, day_question_id, kind, body, answered_late)
  values (d.group_id, me, p_day, 'answer', v_body, d.question_date < app.group_today(d.group_id))
  returning messages.id into v_id;

  perform app.attach_media(v_id, d.group_id, me, p_media);
  return v_id;
end;
$$;

-- [G2] chat after answering today, [G6] thread replies on any readable day.
create or replace function public.post_message(
  p_group uuid,
  p_body text,
  p_media jsonb default '[]'::jsonb,
  p_parent uuid default null,
  p_also_in_group boolean default false,
  p_quoted uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  day uuid;
  parent public.messages;
  v_kind text := 'chat';
  v_id uuid;
begin
  if not app.can_post(me, p_group) then
    raise exception 'cannot_post' using errcode = '42501';
  end if;
  if v_body = '' and coalesce(jsonb_array_length(p_media), 0) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  if p_parent is null then
    day := app.ensure_today_question(p_group);
    if not app.has_answered(me, day) then
      raise exception 'answer_first' using errcode = 'P0001';
    end if;
  else
    select * into parent from public.messages where messages.id = p_parent;
    if not found or parent.group_id <> p_group or parent.kind not in ('answer', 'chat') or parent.deleted_at is not null then
      raise exception 'bad_parent' using errcode = 'P0001';
    end if;
    if not app.can_read_day(me, parent.day_question_id) then
      raise exception 'locked' using errcode = '42501';
    end if;
    v_kind := 'thread_reply';
    day := parent.day_question_id;
  end if;

  if p_quoted is not null and not exists (
    select 1 from public.messages q
    where q.id = p_quoted and q.group_id = p_group and app.can_read_day(me, q.day_question_id)
  ) then
    raise exception 'bad_quote' using errcode = 'P0001';
  end if;

  insert into public.messages (group_id, author_id, day_question_id, kind, parent_id, also_in_group, quoted_message_id, body)
  values (p_group, me, day, v_kind, p_parent, p_parent is not null and coalesce(p_also_in_group, false), p_quoted, v_body)
  returning messages.id into v_id;

  perform app.attach_media(v_id, p_group, me, p_media);
  return v_id;
end;
$$;

create or replace function public.edit_message(p_message uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  m public.messages;
  v_body text := btrim(coalesce(p_body, ''));
begin
  select * into m from public.messages where id = p_message;
  if not found or m.author_id is distinct from me or m.deleted_at is not null then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  if m.created_at < now() - make_interval(mins => app.setting_int('answer_edit_minutes')) then
    raise exception 'edit_window_closed' using errcode = 'P0001';
  end if;
  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  update public.messages set body = v_body, edited_at = now() where id = p_message;
end;
$$;

-- Deleting never re-locks the day (has_answered counts deleted answers).
-- Returns the media paths so the client can remove the files.
create or replace function public.delete_message(p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  paths jsonb;
begin
  if not exists (select 1 from public.messages where id = p_message and author_id = me) then
    raise exception 'not_yours' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(path), '[]'::jsonb) into paths from public.message_media where message_id = p_message;
  delete from public.message_media where message_id = p_message;
  update public.messages set body = '', deleted_at = coalesce(deleted_at, now()) where id = p_message;
  return paths;
end;
$$;

-- Toggle. Members only: peekers read but don't react.
create or replace function public.react(p_message uuid, p_emoji text)
returns boolean
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  m public.messages;
begin
  select * into m from public.messages where id = p_message;
  if not found or m.deleted_at is not null or m.hidden_at is not null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not app.can_post(me, m.group_id) or not app.can_read_day(me, m.day_question_id) then
    raise exception 'cannot_react' using errcode = '42501';
  end if;
  if char_length(coalesce(p_emoji, '')) not between 1 and 16 then
    raise exception 'bad_emoji' using errcode = 'P0001';
  end if;

  delete from public.reactions where message_id = p_message and user_id = me and emoji = p_emoji;
  if found then
    return false;
  end if;
  insert into public.reactions (message_id, user_id, emoji) values (p_message, me, p_emoji);
  return true;
end;
$$;

-- Toggle. The snapshot survives the author deleting the message.
create or replace function public.toggle_bookmark(p_message uuid)
returns boolean
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  m public.messages;
begin
  delete from public.bookmarks where user_id = me and message_id = p_message;
  if found then
    return false;
  end if;

  select * into m from public.messages where id = p_message;
  if not found or m.deleted_at is not null or not app.can_read_day(me, m.day_question_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  insert into public.bookmarks (user_id, message_id, group_id, snapshot)
  select me, m.id, m.group_id, jsonb_build_object(
    'body', m.body,
    'kind', m.kind,
    'author_id', m.author_id,
    'author_name', (select name from public.profiles where id = m.author_id),
    'question', dq.text,
    'question_date', dq.question_date,
    'group_label', app.group_label(m.group_id),
    'created_at', m.created_at
  )
  from public.daily_questions dq
  where dq.id = m.day_question_id;
  return true;
end;
$$;

/* ---------------------------------------------------------------- */
/* Safety: report + block (Apple 1.2)                               */
/* ---------------------------------------------------------------- */

-- Reporters see their own reports so the app can hide what they reported.
create policy "People read their own reports"
  on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()));
grant select on public.reports to authenticated;

create or replace function app.notify_admins_of_report(p_report uuid, p_title text, p_body text)
returns void
language sql
security definer
set search_path = public, app
as $$
  select app.enqueue_push(p.id, 'admin_report', 'report:' || p_report, p_title, p_body, '/admin/reports')
  from public.profiles p
  where p.is_admin and p.banned_at is null;
$$;

create or replace function public.report(p_target_type text, p_target_id uuid, p_reason text, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  subject uuid;
  v_id uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_target_type not in ('user', 'message', 'dm_message', 'group', 'question') then
    raise exception 'bad_target' using errcode = 'P0001';
  end if;

  subject := case p_target_type
    when 'user' then (select profiles.id from public.profiles where profiles.id = p_target_id)
    when 'message' then (select author_id from public.messages where messages.id = p_target_id)
    when 'dm_message' then (
      select m.sender_id from public.dm_messages m
      where m.id = p_target_id and app.is_dm_participant(me, m.thread_id)
    )
    when 'question' then (select author_user_id from public.question_candidates where question_candidates.id = p_target_id)
  end;
  if p_target_type <> 'group' and subject is null and p_target_type <> 'question' then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  select r.id into v_id from public.reports r
  where r.reporter_id = me and r.target_type = p_target_type and r.target_id = p_target_id and r.status = 'open';
  if v_id is not null then
    return v_id;
  end if;

  insert into public.reports (reporter_id, target_type, target_id, subject_user_id, reason, note)
  values (me, p_target_type, p_target_id, subject, p_reason, nullif(btrim(coalesce(p_note, '')), ''))
  returning reports.id into v_id;

  perform app.notify_admins_of_report(v_id, 'New report: ' || replace(p_reason, '_', ' '), 'A ' || replace(p_target_type, '_', ' ') || ' was reported. Review within 24 hours.');
  return v_id;
end;
$$;

-- Blocking also files a low-priority signal for the admin queue.
create or replace function public.block_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or p_user is null or p_user = me then
    raise exception 'bad_target' using errcode = 'P0001';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  if found then
    insert into public.reports (reporter_id, target_type, target_id, subject_user_id, reason)
    values (me, 'block', p_user, p_user, 'blocked');
  end if;
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.user_blocks where blocker_id = auth.uid() and blocked_id = p_user;
$$;

/* ---------------------------------------------------------------- */
/* Pushes for replies and reactions (plan §9)                       */
/* ---------------------------------------------------------------- */

create or replace function app.push_allowed(p_to uuid, p_from uuid, p_group uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select p_to is not null
    and p_to is distinct from p_from
    and not app.is_blocked_pair(p_to, p_from)
    and exists (select 1 from public.memberships where user_id = p_to and group_id = p_group and left_at is null and not muted);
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

create trigger messages_push
  after insert on public.messages
  for each row execute function app.on_message_push();

create or replace function app.on_reaction_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  m public.messages;
  sender text;
begin
  select * into m from public.messages where id = new.message_id;
  if not app.push_allowed(m.author_id, new.user_id, m.group_id) then
    return new;
  end if;
  select coalesce(nullif(name, ''), 'Someone') into sender from public.profiles where id = new.user_id;
  perform app.enqueue_push(
    m.author_id, 'reaction', 'reaction:' || m.id,
    sender || ' reacted ' || new.emoji, left(m.body, 140),
    '/group/' || m.group_id
  );
  return new;
end;
$$;

create trigger reactions_push
  after insert on public.reactions
  for each row execute function app.on_reaction_push();

/* ---------------------------------------------------------------- */
/* Grants                                                           */
/* ---------------------------------------------------------------- */

revoke all on function
  app.blocked_phrase(text), app.assert_clean(text), app.ensure_today_question(uuid), app.publish_due_questions(),
  app.attach_media(uuid, uuid, uuid, jsonb), app.notify_admins_of_report(uuid, text, text),
  app.push_allowed(uuid, uuid, uuid), app.on_message_push(), app.on_reaction_push()
from public;

revoke all on function
  public.group_state(uuid), public.group_days(uuid, date, integer),
  public.post_answer(uuid, text, jsonb), public.post_message(uuid, text, jsonb, uuid, boolean, uuid),
  public.edit_message(uuid, text), public.delete_message(uuid), public.react(uuid, text),
  public.toggle_bookmark(uuid), public.report(text, uuid, text, text),
  public.block_user(uuid), public.unblock_user(uuid)
from public, anon;

grant execute on function
  public.group_state(uuid), public.group_days(uuid, date, integer),
  public.post_answer(uuid, text, jsonb), public.post_message(uuid, text, jsonb, uuid, boolean, uuid),
  public.edit_message(uuid, text), public.delete_message(uuid), public.react(uuid, text),
  public.toggle_bookmark(uuid), public.report(text, uuid, text, text),
  public.block_user(uuid), public.unblock_user(uuid)
to authenticated;
