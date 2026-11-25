-- htg.chat Phase 4: the question queue [R7], rollover (plan §6.3), group
-- timezone recompute, question pushes, question admin for the website (D21)
-- and the service-role surface the AI question agent writes through.

/* ---------------------------------------------------------------- */
/* Helpers                                                          */
/* ---------------------------------------------------------------- */

create or replace function app.safe_tz(p_tz text)
returns text
language sql
stable
set search_path = public
as $$
  select coalesce(
    (select name from pg_timezone_names where name = nullif(btrim(coalesce(p_tz, '')), '') limit 1),
    'America/New_York'
  );
$$;

create or replace function app.queue_date(p_group uuid)
returns date
language sql
stable
set search_path = public, app
as $$
  select app.group_today(p_group) + 1;
$$;

create or replace function app.assert_admin()
returns void
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

create or replace function app.clean_question(p_text text)
returns text
language plpgsql
immutable
set search_path = public, app
as $$
declare
  t text := regexp_replace(btrim(coalesce(p_text, '')), '\s+', ' ', 'g');
begin
  if char_length(t) < 5 or char_length(t) > 140 then
    raise exception 'bad_length' using errcode = 'P0001';
  end if;
  perform app.assert_clean(t);
  return t;
end;
$$;

/* ---------------------------------------------------------------- */
/* Rollover: publish today's question from the queue                */
/* ---------------------------------------------------------------- */

-- Winner (plan §6.3): pinned → most votes (≥1; members beat AI on ties,
-- earlier wins) → admin candidate → top-ranked AI candidate → bank → generic.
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
  win public.question_candidates;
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

  perform pg_advisory_xact_lock(hashtext('rollover:' || p_group::text));
  select id into q from public.daily_questions where group_id = p_group and question_date = d;
  if q is not null then
    return q;
  end if;

  select c.* into win
  from public.question_candidates c
  left join lateral (select count(*) as n from public.question_votes v where v.candidate_id = c.id) v on true
  left join public.profiles a on a.id = c.author_user_id
  where c.group_id = p_group
    and c.for_date = d
    and c.status = 'open'
    and c.hidden_at is null
    and a.banned_at is null
    and (c.pinned or v.n > 0 or c.source in ('ai', 'admin'))
  order by c.pinned desc, v.n desc, (c.source = 'member') desc, (c.source = 'admin') desc,
           c.ai_rank nulls last, c.created_at
  limit 1;

  if win.id is not null then
    insert into public.daily_questions (group_id, question_date, text, theme, source, candidate_id, asked_by_user_id)
    values (
      p_group, d, win.text, win.theme, win.source, win.id,
      case when win.source = 'member' then win.author_user_id end
    )
    on conflict (group_id, question_date) do nothing
    returning id into q;

    if q is not null then
      update public.question_candidates set status = 'picked' where id = win.id;
      if win.source = 'member' then
        perform app.enqueue_push(
          win.author_user_id, 'question_picked', 'picked:' || win.id,
          'Your question was picked', win.text, '/group/' || p_group
        );
      end if;
    end if;
  else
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
      p_group, d,
      coalesce(pick.text, 'What was the best decision you made for your business this week?'),
      coalesce(pick.theme, 'product'),
      'bank'
    )
    on conflict (group_id, question_date) do nothing
    returning id into q;

    if q is not null and pick.id is not null then
      update public.question_bank set used_count = used_count + 1 where id = pick.id;
    end if;
  end if;

  update public.question_candidates
  set status = 'expired'
  where group_id = p_group and for_date <= d and status = 'open';

  if q is null then
    select id into q from public.daily_questions where group_id = p_group and question_date = d;
  end if;
  return q;
end;
$$;

create or replace function app.rollover_questions()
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

drop function if exists app.publish_due_questions();

/* ---------------------------------------------------------------- */
/* Group timezone (D7): mode of member timezones                    */
/* ---------------------------------------------------------------- */

-- Only switches when both zones agree on today's date, so no group skips or
-- repeats a question day. Runs daily, so a skipped switch lands soon after.
create or replace function app.recompute_group_tz()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  n integer;
begin
  with votes as (
    select m.group_id, app.safe_tz(p.timezone) as tz, count(*) as members
    from public.memberships m
    join public.profiles p on p.id = m.user_id
    where m.left_at is null and nullif(btrim(coalesce(p.timezone, '')), '') is not null
    group by m.group_id, app.safe_tz(p.timezone)
  ),
  winners as (
    select distinct on (group_id) group_id, tz
    from votes
    order by group_id, members desc, tz
  )
  update public.groups g
  set timezone = w.tz
  from winners w
  where g.id = w.group_id
    and g.status = 'active'
    and g.timezone <> w.tz
    and (now() at time zone w.tz)::date = (now() at time zone g.timezone)::date;
  get diagnostics n = row_count;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* Question drop push: 08:00 user-local (plan §9)                   */
/* ---------------------------------------------------------------- */

-- One push per question per person, between 08:00 and 11:59 local, for the
-- primary group's question when they haven't answered it.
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
    select p.id as user_id, m.group_id, dq.id as day_id, dq.text
    from public.profiles p
    join public.memberships m on m.user_id = p.id and m.is_primary and m.left_at is null and not m.muted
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
      'Today''s question', r.text, '/group/' || r.group_id
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

do $$
begin
  perform cron.unschedule('htg-rollover-questions');
exception when others then null;
end $$;
do $$
begin
  perform cron.unschedule('htg-group-timezones');
exception when others then null;
end $$;
do $$
begin
  perform cron.unschedule('htg-question-drops');
exception when others then null;
end $$;

do $$
begin
  perform cron.schedule('htg-rollover-questions', '*/5 * * * *', $cron$select app.rollover_questions()$cron$);
  perform cron.schedule('htg-group-timezones', '0 12 * * *', $cron$select app.recompute_group_tz()$cron$);
  perform cron.schedule('htg-question-drops', '*/10 * * * *', $cron$select app.push_question_drops()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

/* ---------------------------------------------------------------- */
/* [R7] queue: submit, withdraw, vote, read                         */
/* ---------------------------------------------------------------- */

create or replace function public.submit_question(p_group uuid, p_text text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  t text;
  v_id uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not app.can_post(me, p_group) then
    raise exception 'cannot_post' using errcode = 'P0001';
  end if;
  t := app.clean_question(p_text);

  begin
    insert into public.question_candidates (group_id, for_date, text, source, author_user_id)
    values (p_group, app.queue_date(p_group), t, 'member', me)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'already_submitted' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

create or replace function public.withdraw_question(p_candidate uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  delete from public.question_candidates
  where id = p_candidate and author_user_id = auth.uid() and source = 'member' and status = 'open';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

-- Toggles your vote. Only on tomorrow's open queue, never your own.
create or replace function public.vote_question(p_candidate uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  c public.question_candidates;
  voted boolean;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into c from public.question_candidates where id = p_candidate;
  if not found or c.hidden_at is not null or not app.is_member(me, c.group_id) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if c.status <> 'open' or c.for_date <> app.queue_date(c.group_id) then
    raise exception 'voting_closed' using errcode = 'P0001';
  end if;
  if c.author_user_id = me then
    raise exception 'own_question' using errcode = 'P0001';
  end if;

  delete from public.question_votes where candidate_id = p_candidate and user_id = me;
  voted := not found;
  if voted then
    insert into public.question_votes (candidate_id, user_id) values (p_candidate, me);
  end if;

  return jsonb_build_object(
    'voted', voted,
    'votes', (select count(*) from public.question_votes where candidate_id = p_candidate)
  );
end;
$$;

create or replace function public.question_queue(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  g public.groups;
  d date;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not app.is_member(me, p_group) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select * into g from public.groups where id = p_group;
  d := app.queue_date(p_group);

  return jsonb_build_object(
    'for_date', d,
    'closes_at', (d::timestamp at time zone g.timezone),
    'can_submit', app.can_post(me, p_group),
    'my_candidate_id', (
      select id from public.question_candidates
      where group_id = p_group and for_date = d and author_user_id = me and source = 'member'
    ),
    'items', coalesce((
      select jsonb_agg(item order by (item ->> 'votes')::integer desc, (item ->> 'source') = 'member' desc, item ->> 'created_at')
      from (
        select jsonb_build_object(
          'id', c.id,
          'text', c.text,
          'source', c.source,
          'author_id', case when c.source = 'member' then c.author_user_id end,
          'author_name', case when c.source = 'member' then nullif(a.name, '') end,
          'mine', c.author_user_id = me,
          'votes', (select count(*) from public.question_votes v where v.candidate_id = c.id),
          'voted', exists (select 1 from public.question_votes v where v.candidate_id = c.id and v.user_id = me),
          'created_at', c.created_at
        ) as item
        from public.question_candidates c
        left join public.profiles a on a.id = c.author_user_id
        where c.group_id = p_group
          and c.for_date = d
          and c.status = 'open'
          and c.hidden_at is null
          and (a.id is null or (a.banned_at is null and not app.is_blocked_pair(me, a.id)))
      ) items
    ), '[]'::jsonb)
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* Question admin (website, is_admin)                               */
/* ---------------------------------------------------------------- */

create or replace function public.admin_question_board()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return coalesce((
    select jsonb_agg(board order by board ->> 'label')
    from (
      select jsonb_build_object(
        'group_id', g.id,
        'label', app.group_label(g.id),
        'timezone', g.timezone,
        'member_count', (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null),
        'for_date', app.queue_date(g.id),
        'closes_at', (app.queue_date(g.id)::timestamp at time zone g.timezone),
        'today', (
          select jsonb_build_object('id', dq.id, 'date', dq.question_date, 'text', dq.text, 'source', dq.source,
                                    'published_at', dq.published_at, 'edited_at', dq.edited_at)
          from public.daily_questions dq
          where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
        ),
        'candidates', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', c.id,
            'text', c.text,
            'theme', c.theme,
            'source', c.source,
            'author_name', nullif(a.name, ''),
            'votes', (select count(*) from public.question_votes v where v.candidate_id = c.id),
            'pinned', c.pinned,
            'status', c.status,
            'hidden', c.hidden_at is not null,
            'ai_rationale', c.ai_rationale,
            'ai_rank', c.ai_rank,
            'created_at', c.created_at
          ) order by c.pinned desc, c.status = 'vetoed', c.created_at)
          from public.question_candidates c
          left join public.profiles a on a.id = c.author_user_id
          where c.group_id = g.id and c.for_date = app.queue_date(g.id)
        ), '[]'::jsonb)
      ) as board
      from public.groups g
      where g.status = 'active'
    ) boards
  ), '[]'::jsonb);
end;
$$;

-- p_action: pin | unpin | veto | restore | edit (with p_text).
create or replace function public.admin_update_candidate(p_candidate uuid, p_action text, p_text text default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  c public.question_candidates;
begin
  perform app.assert_admin();
  select * into c from public.question_candidates where id = p_candidate;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if c.status = 'picked' or c.status = 'expired' then
    raise exception 'already_closed' using errcode = 'P0001';
  end if;

  case p_action
    when 'pin' then
      update public.question_candidates set pinned = false
      where group_id = c.group_id and for_date = c.for_date and pinned;
      update public.question_candidates set pinned = true, status = 'open' where id = c.id;
    when 'unpin' then
      update public.question_candidates set pinned = false where id = c.id;
    when 'veto' then
      update public.question_candidates set status = 'vetoed', pinned = false where id = c.id;
    when 'restore' then
      update public.question_candidates set status = 'open' where id = c.id;
    when 'edit' then
      update public.question_candidates set text = app.clean_question(p_text) where id = c.id;
    else
      raise exception 'bad_action' using errcode = 'P0001';
  end case;
end;
$$;

create or replace function public.admin_add_candidate(p_group uuid, p_text text, p_pin boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
begin
  perform app.assert_admin();
  if not exists (select 1 from public.groups where id = p_group and status = 'active') then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  insert into public.question_candidates (group_id, for_date, text, source, author_user_id)
  values (p_group, app.queue_date(p_group), app.clean_question(p_text), 'admin', auth.uid())
  returning id into v_id;
  if p_pin then
    perform public.admin_update_candidate(v_id, 'pin');
  end if;
  return v_id;
end;
$$;

-- Fixes a published question's wording. Answers stay attached.
create or replace function public.admin_edit_question(p_day uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  update public.daily_questions set text = app.clean_question(p_text), edited_at = now() where id = p_day;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

/* ---------------------------------------------------------------- */
/* AI question agent (service role, /api/cron/question-agent)       */
/* ---------------------------------------------------------------- */

-- Groups that still need AI candidates for tomorrow.
create or replace function public.admin_agent_groups()
returns setof uuid
language sql
stable
security definer
set search_path = public, app
as $$
  select g.id
  from public.groups g
  where g.status = 'active'
    and exists (select 1 from public.memberships m where m.group_id = g.id and m.left_at is null)
    and not exists (
      select 1 from public.question_candidates c
      where c.group_id = g.id and c.for_date = app.queue_date(g.id) and c.source = 'ai'
    );
$$;

-- Plan §6.4 inputs. Aggregates only: no names, no exact revenue.
create or replace function public.admin_agent_context(p_group uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with g as (
    select g.*, b.label as band_label, c.label as category_label
    from public.groups g
    join public.bands b on b.id = g.band_id
    left join public.categories c on c.slug = g.category
    where g.id = p_group
  ),
  members as (
    select m.user_id from public.memberships m where m.group_id = p_group and m.left_at is null
  ),
  history as (
    select dq.id, dq.question_date, dq.text, dq.theme, dq.source,
      (select count(*) from public.messages x where x.day_question_id = dq.id and x.kind = 'answer' and x.hidden_at is null) as answers,
      (select count(*) from public.messages x where x.day_question_id = dq.id and x.kind in ('chat', 'thread_reply') and x.hidden_at is null) as replies,
      (select count(*) from public.reactions r join public.messages x on x.id = r.message_id where x.day_question_id = dq.id) as reactions,
      (select coalesce(round(avg(char_length(x.body))), 0) from public.messages x where x.day_question_id = dq.id and x.kind = 'answer' and x.hidden_at is null) as avg_len
    from public.daily_questions dq
    where dq.group_id = p_group and dq.question_date > app.group_today(p_group) - 60
  )
  select jsonb_build_object(
    'group_id', g.id,
    'band', g.band_label,
    'band_id', g.band_id,
    'kind', g.kind,
    'category', g.category_label,
    'for_date', app.queue_date(g.id),
    'candidates_wanted', app.setting_int('ai_candidates_per_day'),
    'member_count', (select count(*) from members),
    'active_answerers_7d', (
      select count(distinct x.author_id) from public.messages x
      where x.group_id = p_group and x.kind = 'answer' and x.created_at > now() - interval '7 days'
    ),
    'category_mix', (
      select coalesce(jsonb_object_agg(label, n), '{}'::jsonb)
      from (
        select c.label, count(*) as n
        from members mm join public.products p on p.user_id = mm.user_id join public.categories c on c.slug = p.category
        group by c.label
      ) mix
    ),
    'products', (
      select coalesce(jsonb_agg(one_liner), '[]'::jsonb)
      from (
        select p.one_liner from members mm join public.products p on p.user_id = mm.user_id
        where p.one_liner <> '' order by p.updated_at desc limit 40
      ) pl
    ),
    'recent_questions', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', h.question_date, 'text', h.text, 'theme', h.theme, 'source', h.source,
        'answer_rate', case when (select count(*) from members) > 0 then round(h.answers::numeric / (select count(*) from members), 2) else 0 end,
        'replies', h.replies, 'reactions', h.reactions, 'avg_answer_length', h.avg_len
      ) order by h.question_date desc), '[]'::jsonb)
      from history h
    ),
    'recent_themes', (
      select coalesce(jsonb_object_agg(theme, n), '{}'::jsonb)
      from (
        select h.theme, count(*) as n from history h
        where h.theme is not null and h.question_date > app.group_today(p_group) - 14
        group by h.theme
      ) t
    ),
    'last_3_themes', (
      select coalesce(jsonb_agg(theme), '[]'::jsonb)
      from (select h.theme from history h where h.theme is not null order by h.question_date desc limit 3) t
    ),
    'neighbour_hits', (
      select coalesce(jsonb_agg(jsonb_build_object('text', text, 'theme', theme, 'band', band, 'answer_rate', rate)), '[]'::jsonb)
      from (
        select dq.text, dq.theme, b.label as band,
          round((select count(*) from public.messages x where x.day_question_id = dq.id and x.kind = 'answer')::numeric
                / greatest((select count(*) from public.memberships m where m.group_id = og.id and m.left_at is null), 1), 2) as rate
        from public.daily_questions dq
        join public.groups og on og.id = dq.group_id
        join public.bands b on b.id = og.band_id
        where og.id <> p_group
          and abs(app.band_rank(og.band_id) - app.band_rank((select band_id from g))) <= 1
          and dq.question_date > current_date - 30
          and (select count(*) from public.memberships m where m.group_id = og.id and m.left_at is null) >= 3
        order by rate desc
        limit 10
      ) n
    ),
    'open_candidates', (
      select coalesce(jsonb_agg(c.text), '[]'::jsonb)
      from public.question_candidates c
      where c.group_id = p_group and c.for_date = app.queue_date(p_group) and c.status = 'open'
    ),
    'bank', (
      select coalesce(jsonb_agg(jsonb_build_object('text', qb.text, 'theme', qb.theme)), '[]'::jsonb)
      from (
        select qb.text, qb.theme
        from public.question_bank qb
        where qb.active
          and (qb.categories is null or g.category is null or g.category = any (qb.categories))
          and (qb.min_band is null or app.band_rank(g.band_id) >= app.band_rank(qb.min_band))
          and (qb.max_band is null or app.band_rank(g.band_id) <= app.band_rank(qb.max_band))
          and not exists (
            select 1 from public.daily_questions x
            where x.group_id = p_group and x.text = qb.text and x.question_date > app.group_today(p_group) - 90
          )
        order by qb.used_count, random()
        limit 30
      ) qb
    )
  )
  from g;
$$;

create or replace function public.admin_log_ai_run(
  p_kind text,
  p_group uuid,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_status text,
  p_error text default null,
  p_meta jsonb default '{}'::jsonb
)
returns uuid
language sql
security definer
set search_path = public, app
as $$
  insert into app.ai_runs (kind, group_id, model, input_tokens, output_tokens, status, error, meta)
  values (p_kind, p_group, p_model, p_input_tokens, p_output_tokens, p_status, p_error, coalesce(p_meta, '{}'::jsonb))
  returning id;
$$;

-- p_items: [{text, theme, rationale}] in the agent's ranked order. Items that
-- fail the filter or length are skipped; returns how many were inserted.
create or replace function public.admin_add_ai_candidates(p_group uuid, p_run uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  item jsonb;
  t text;
  rank smallint := 0;
  n integer := 0;
begin
  for item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    rank := rank + 1;
    begin
      t := app.clean_question(item ->> 'text');
    exception when others then
      continue;
    end;
    insert into public.question_candidates (group_id, for_date, text, theme, source, ai_rationale, ai_rank, ai_run_id)
    values (
      p_group, app.queue_date(p_group), t,
      (select slug from public.themes where slug = item ->> 'theme'),
      'ai', left(item ->> 'rationale', 500), rank, p_run
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* Question bank (cold start + fallback, ~150)                      */
/* ---------------------------------------------------------------- */

insert into public.question_bank (text, theme, min_band, max_band, categories) values
  -- Pre-revenue and first dollars
  ('What is stopping you from charging for it today?', 'pricing', 'pre_revenue', 'b0_1k', null),
  ('How did you get your first paying customer?', 'channels', 'b0_1k', 'b1_5k', null),
  ('Who have you talked to this week who could pay for this?', 'channels', 'pre_revenue', 'b0_1k', null),
  ('What did you cut from v1 to ship it sooner?', 'product', 'pre_revenue', 'b1_5k', null),
  ('How do you know people actually want this?', 'product', 'pre_revenue', 'b0_1k', null),
  ('What is your launch plan, in one sentence?', 'channels', 'pre_revenue', 'b0_1k', null),
  ('What is the smallest version of your product someone would pay for?', 'product', 'pre_revenue', 'b0_1k', null),
  ('How many hours did you put in this week, and on what?', 'burnout', 'pre_revenue', 'b1_5k', null),
  ('What was your first price, and how did you pick it?', 'pricing', 'b0_1k', 'b5_10k', null),
  ('What did your first 10 users have in common?', 'channels', 'b0_1k', 'b5_10k', null),
  ('Did you launch on Product Hunt, and was it worth it?', 'channels', 'pre_revenue', 'b5_10k', null),
  ('What is the one feature people ask for that you refuse to build?', 'product', 'b0_1k', null, null),
  ('Free trial, freemium, or paid from day one? Why?', 'pricing', 'pre_revenue', 'b5_10k', null),
  ('What did you build before this, and why did it not work?', 'product', 'pre_revenue', 'b5_10k', null),
  ('How are you funding yourself while you build?', 'fundraising', 'pre_revenue', 'b1_5k', null),
  ('What would make you quit this project?', 'burnout', 'pre_revenue', 'b1_5k', null),
  ('Where did you find your first beta testers?', 'channels', 'pre_revenue', 'b0_1k', null),
  ('What is one assumption about your users you got wrong?', 'product', 'pre_revenue', 'b5_10k', null),
  ('What did you learn from your last 5 user calls?', 'product', 'pre_revenue', 'b5_10k', null),
  ('How long did it take from first commit to first dollar?', 'product', 'b0_1k', 'b5_10k', null),

  -- Pricing
  ('When did you last raise prices, and did anyone leave?', 'pricing', 'b1_5k', null, null),
  ('What is your cheapest plan, and should it exist?', 'pricing', 'b1_5k', null, null),
  ('How do you handle discount requests?', 'pricing', 'b1_5k', null, null),
  ('What share of your revenue comes from your top plan?', 'pricing', 'b5_10k', null, null),
  ('Do you grandfather old customers on price changes?', 'pricing', 'b1_5k', null, null),
  ('Have you tried usage-based pricing? How did it go?', 'pricing', 'b1_5k', null, null),
  ('What did you learn from your pricing page analytics?', 'pricing', 'b1_5k', null, null),
  ('Lifetime deals: worth it or a trap?', 'pricing', 'b0_1k', 'b10_25k', null),
  ('What price would you charge if you were not scared?', 'pricing', 'b0_1k', null, null),
  ('How many pricing tiers do you have, and which one sells?', 'pricing', 'b1_5k', null, null),
  ('What is your trial length, and have you tested a different one?', 'pricing', 'b1_5k', null, null),
  ('What is your average revenue per customer, roughly, and is it going up?', 'pricing', 'b5_10k', null, null),
  ('Have you added an enterprise or team plan? What changed?', 'pricing', 'b10_25k', null, null),
  ('Weekly, monthly or annual subscriptions: which converts best for you?', 'pricing', 'b0_1k', null, array['mobile']),
  ('How did you price your AI features against your model costs?', 'pricing', 'b0_1k', null, array['ai']),

  -- Channels
  ('Which channel would you double down on if you had one more month?', 'channels', 'b0_1k', null, null),
  ('What is your best performing piece of content ever?', 'channels', 'b1_5k', null, null),
  ('Does building in public bring you customers?', 'channels', 'pre_revenue', null, null),
  ('Have paid ads ever worked for you? What did they cost?', 'channels', 'b1_5k', null, null),
  ('How much of your signups come from SEO?', 'channels', 'b1_5k', null, null),
  ('What is the best community you have found customers in?', 'channels', 'b0_1k', null, null),
  ('Do you run an affiliate program? Is it worth it?', 'channels', 'b5_10k', null, null),
  ('What partnership or integration brought the most users?', 'channels', 'b1_5k', null, null),
  ('How do you get word of mouth going?', 'channels', 'b0_1k', null, null),
  ('What marketing channel did you quit, and why?', 'channels', 'b1_5k', null, null),
  ('Cold email or cold DM: does either work for you?', 'channels', 'b0_1k', null, null),
  ('How do you track where customers come from?', 'channels', 'b1_5k', null, null),
  ('What is your App Store search strategy?', 'channels', 'b0_1k', null, array['mobile']),
  ('Have short-form videos brought you installs?', 'channels', 'b0_1k', null, array['mobile', 'ai', 'ecom']),
  ('How do developers find your tool?', 'channels', 'b0_1k', null, array['devtools']),
  ('Which marketplace or sales channel sells best for you?', 'channels', 'b0_1k', null, array['ecom']),
  ('Have you sponsored a newsletter or podcast? What happened?', 'channels', 'b5_10k', null, null),
  ('What is one growth experiment you ran this month?', 'channels', 'b1_5k', null, null),

  -- Retention
  ('What is your monthly churn, roughly, and what moved it?', 'retention', 'b1_5k', null, null),
  ('What happens in the first 5 minutes after someone signs up?', 'retention', 'b0_1k', null, null),
  ('What is your activation metric?', 'retention', 'b1_5k', null, null),
  ('Do you ask churned customers why they left? What do they say?', 'retention', 'b1_5k', null, null),
  ('What is the stickiest feature in your product?', 'retention', 'b1_5k', null, null),
  ('Have you tried a pause option instead of cancel?', 'retention', 'b1_5k', null, null),
  ('How do you win back customers who left?', 'retention', 'b5_10k', null, null),
  ('What does your onboarding email sequence look like?', 'retention', 'b0_1k', null, null),
  ('What do your longest-staying customers do differently?', 'retention', 'b5_10k', null, null),
  ('How do you handle failed payments?', 'retention', 'b1_5k', null, null),
  ('What is your day 7 retention, and what lifted it?', 'retention', 'b0_1k', null, array['mobile']),
  ('Do push notifications help or hurt your retention?', 'retention', 'b0_1k', null, array['mobile']),
  ('What makes a customer expand their plan?', 'retention', 'b10_25k', null, null),
  ('How often do you talk to existing customers?', 'retention', 'b1_5k', null, null),
  ('What is your repeat purchase rate, and how do you push it?', 'retention', 'b0_1k', null, array['ecom']),

  -- Product
  ('What did you ship last week, and did anyone notice?', 'product', 'b0_1k', null, null),
  ('How do you collect feature requests?', 'product', 'b1_5k', null, null),
  ('What is a feature you removed, and what happened?', 'product', 'b1_5k', null, null),
  ('What is on your roadmap that you are least sure about?', 'product', 'b1_5k', null, null),
  ('How do you decide between fixing bugs and building new things?', 'product', 'b1_5k', null, null),
  ('What is the most underrated part of your product?', 'product', 'b0_1k', null, null),
  ('How do you test a new idea before building it?', 'product', 'pre_revenue', null, null),
  ('What is your release cadence?', 'product', 'b1_5k', null, null),
  ('What did a competitor ship that made you rethink something?', 'product', 'b1_5k', null, null),
  ('What is the biggest technical debt you are carrying?', 'product', 'b5_10k', null, null),
  ('How has AI changed how you build?', 'product', 'pre_revenue', null, null),
  ('What would you build if you started a second product?', 'product', 'b5_10k', null, null),
  ('What part of your product do users misunderstand most?', 'product', 'b0_1k', null, null),
  ('How do you price and ship model upgrades without breaking users?', 'product', 'b1_5k', null, array['ai']),
  ('What is your docs setup, and do people read them?', 'product', 'b0_1k', null, array['devtools']),
  ('Open source or closed: what did you choose and why?', 'product', 'pre_revenue', null, array['devtools', 'ai']),
  ('What is your app review rating, and what moved it?', 'product', 'b0_1k', null, array['mobile']),

  -- Hiring
  ('Who would your first hire be, and when?', 'hiring', 'b1_5k', 'b10_25k', null),
  ('Have you used contractors? What worked?', 'hiring', 'b1_5k', null, null),
  ('What task would you outsource first?', 'hiring', 'b1_5k', null, null),
  ('How do you find good freelancers?', 'hiring', 'b1_5k', null, null),
  ('What is the first role you hired for, and would you do it again?', 'hiring', 'b10_25k', null, null),
  ('Do you have a co-founder? Would you want one?', 'hiring', 'pre_revenue', null, null),
  ('How do you hand off work without it getting worse?', 'hiring', 'b5_10k', null, null),
  ('What does your support coverage look like on weekends?', 'hiring', 'b5_10k', null, null),
  ('Have you hired someone for growth? How did it go?', 'hiring', 'b10_25k', null, null),
  ('How do you pay your team: salary, contract or equity?', 'hiring', 'b25_50k', null, null),

  -- Fundraising
  ('Would you take VC money for this business? Why or why not?', 'fundraising', 'b1_5k', null, null),
  ('Have you been approached by acquirers?', 'fundraising', 'b10_25k', null, null),
  ('What would make you sell your business?', 'fundraising', 'b5_10k', null, null),
  ('Have you looked at revenue-based financing?', 'fundraising', 'b10_25k', null, null),
  ('Do you pay yourself a salary yet?', 'fundraising', 'b1_5k', null, null),
  ('How many months of runway do you have?', 'fundraising', 'pre_revenue', 'b10_25k', null),
  ('Have you raised from angels? What did they add?', 'fundraising', 'b1_5k', null, null),
  ('What MRR would let you quit your job?', 'fundraising', 'pre_revenue', 'b5_10k', null),
  ('What did you spend your first profits on?', 'fundraising', 'b1_5k', null, null),

  -- Tooling
  ('What is your full stack, from code to billing?', 'tooling', 'pre_revenue', null, null),
  ('What tool did you cancel this year?', 'tooling', 'b0_1k', null, null),
  ('How much do you spend on tools each month?', 'tooling', 'b0_1k', null, null),
  ('What automation saves you the most time?', 'tooling', 'b1_5k', null, null),
  ('Which AI coding tool do you use, and for what?', 'tooling', 'pre_revenue', null, null),
  ('What is your analytics setup?', 'tooling', 'b0_1k', null, null),
  ('How do you handle payments and taxes?', 'tooling', 'b0_1k', null, null),
  ('What is your hosting bill, and is it a problem?', 'tooling', 'b1_5k', null, null),
  ('What tool do you wish existed?', 'tooling', 'pre_revenue', null, null),
  ('What is your support tool, and would you switch?', 'tooling', 'b1_5k', null, null),
  ('How do you keep your model costs under control?', 'tooling', 'b0_1k', null, array['ai']),
  ('What does your CI and release setup look like?', 'tooling', 'b0_1k', null, array['devtools', 'mobile']),

  -- Ops
  ('How do you do your books?', 'ops', 'b1_5k', null, null),
  ('Have you set up a company yet? Where and why?', 'ops', 'pre_revenue', 'b5_10k', null),
  ('What is your refund policy, and how often is it used?', 'ops', 'b1_5k', null, null),
  ('How do you handle chargebacks or fraud?', 'ops', 'b5_10k', null, null),
  ('What is your weekly routine for running the business?', 'ops', 'b1_5k', null, null),
  ('What legal thing do you wish you had done earlier?', 'ops', 'b1_5k', null, null),
  ('How many support tickets do you get a week?', 'ops', 'b1_5k', null, null),
  ('What dashboard do you look at most?', 'ops', 'b1_5k', null, null),
  ('How do you handle a bad review or angry customer?', 'ops', 'b0_1k', null, null),
  ('What is your process when something breaks in production?', 'ops', 'b1_5k', null, null),
  ('How do you deal with App Store review rejections?', 'ops', 'pre_revenue', null, array['mobile']),
  ('How do you manage inventory and shipping?', 'ops', 'b0_1k', null, array['ecom']),

  -- Burnout and the solo life
  ('What do you do when you lose motivation?', 'burnout', 'pre_revenue', null, null),
  ('How do you protect your focus time?', 'burnout', 'pre_revenue', null, null),
  ('Do you take weekends off?', 'burnout', 'pre_revenue', null, null),
  ('What is the loneliest part of building solo?', 'burnout', 'pre_revenue', null, null),
  ('When did you last take a real break?', 'burnout', 'b1_5k', null, null),
  ('What habit has helped your business most?', 'burnout', 'pre_revenue', null, null),
  ('How do you handle comparing yourself to other founders?', 'burnout', 'pre_revenue', null, null),
  ('What is the hardest decision you made this month?', 'burnout', 'b0_1k', null, null),
  ('How do you balance this with a job or family?', 'burnout', 'pre_revenue', null, null),
  ('What would you tell yourself a year ago?', 'burnout', 'pre_revenue', null, null),
  ('What is one win from this week, however small?', 'burnout', 'pre_revenue', null, null),
  ('What is the biggest mistake you made this year?', 'product', 'b0_1k', null, null),
  ('What is something you are proud of that does not show up in MRR?', 'burnout', 'pre_revenue', null, null),
  ('What scares you most about the next 6 months?', 'burnout', 'b0_1k', null, null),
  ('What is one thing you would change about how you work?', 'burnout', 'pre_revenue', null, null),
  ('Who do you turn to for advice when you are stuck?', 'burnout', 'pre_revenue', null, null)
on conflict (text) do nothing;

/* ---------------------------------------------------------------- */
/* Grants                                                           */
/* ---------------------------------------------------------------- */

revoke all on function
  app.safe_tz(text), app.queue_date(uuid), app.assert_admin(), app.clean_question(text),
  app.ensure_today_question(uuid), app.rollover_questions(), app.recompute_group_tz(), app.push_question_drops()
from public;

revoke all on function
  public.submit_question(uuid, text), public.withdraw_question(uuid), public.vote_question(uuid),
  public.question_queue(uuid), public.admin_question_board(), public.admin_update_candidate(uuid, text, text),
  public.admin_add_candidate(uuid, text, boolean), public.admin_edit_question(uuid, text),
  public.admin_agent_groups(), public.admin_agent_context(uuid),
  public.admin_log_ai_run(text, uuid, text, integer, integer, text, text, jsonb),
  public.admin_add_ai_candidates(uuid, uuid, jsonb)
from public, anon;

grant execute on function
  public.submit_question(uuid, text), public.withdraw_question(uuid), public.vote_question(uuid),
  public.question_queue(uuid), public.admin_question_board(), public.admin_update_candidate(uuid, text, text),
  public.admin_add_candidate(uuid, text, boolean), public.admin_edit_question(uuid, text)
to authenticated;

revoke execute on function
  public.admin_agent_groups(), public.admin_agent_context(uuid),
  public.admin_log_ai_run(text, uuid, text, integer, integer, text, text, jsonb),
  public.admin_add_ai_candidates(uuid, uuid, jsonb)
from authenticated;

grant execute on function
  public.admin_agent_groups(), public.admin_agent_context(uuid),
  public.admin_log_ai_run(text, uuid, text, integer, integer, text, text, jsonb),
  public.admin_add_ai_candidates(uuid, uuid, jsonb)
to service_role;
