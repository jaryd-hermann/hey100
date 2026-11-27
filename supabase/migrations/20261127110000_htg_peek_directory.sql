-- htg.chat Phase 5 [P1][P2] + group directory.
-- start_peek() spends a peek (plan §5); app.peek_state() is the one state rule the
-- ladder and the group screen share. group_state gains all-time peeks and the
-- caller's peek state; group_days gains per-day peeks, answer power and answerer
-- faces; group_search searches one group within what you can read.

/* ---------------------------------------------------------------- */
/* Peek state + spending                                            */
/* ---------------------------------------------------------------- */

create or replace function app.peeks_left(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public, app
as $$
  select app.peek_credits(p_user)
    + case when app.user_plan(p_user) = 'pro'
        then greatest(0, app.setting_int('pro_peeks_per_week') - app.weekly_peeks_used(p_user))
        else 0 end;
$$;

-- member | not_above | needs_plan | eavesdropping | beyond_plan | peeked_today |
-- needs_answer | out_of_peeks | peekable
create or replace function app.peek_state(p_user uuid, p_group uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_plan text := app.user_plan(p_user);
  v_above integer := app.bands_above(p_user, p_group);
begin
  if app.is_member(p_user, p_group) then
    return 'member';
  end if;
  if v_above is null or v_above <= 0 then
    return 'not_above';
  end if;
  if v_plan = 'none' or app.user_band(p_user) is null then
    return 'needs_plan';
  end if;
  if v_plan = 'ultimate' then
    if exists (select 1 from public.eavesdrops e where e.user_id = p_user and e.group_id = p_group) then
      return 'eavesdropping';
    end if;
    return case when app.has_answered_any_today(p_user) then 'peekable' else 'needs_answer' end;
  end if;
  if v_above > app.setting_int('pro_peek_band_range') then
    return 'beyond_plan';
  end if;
  if app.peeked(p_user, p_group, app.group_today(p_group)) then
    return 'peeked_today';
  end if;
  if app.peeks_left(p_user) <= 0 then
    return case when v_plan = 'member' then 'needs_plan' else 'out_of_peeks' end;
  end if;
  if not app.has_answered_any_today(p_user) then
    return 'needs_answer';
  end if;
  return 'peekable';
end;
$$;

-- Idempotent per (user, group, that group's today). Ultimate visits are recorded
-- too (free) so the group's peek counts include them.
create or replace function public.start_peek(p_group uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
  v_above integer;
  v_date date;
  v_source text;
  v_peek uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtext('peek:' || me::text));

  if app.is_member(me, p_group) then
    raise exception 'already_member';
  end if;
  v_above := app.bands_above(me, p_group);
  if v_above is null or v_above <= 0 then
    raise exception 'not_above';
  end if;
  v_plan := app.user_plan(me);
  if v_plan = 'none' or app.user_band(me) is null then
    raise exception 'needs_plan';
  end if;
  if not app.has_answered_any_today(me) then
    raise exception 'needs_answer';
  end if;

  perform app.ensure_today_question(p_group);
  v_date := app.group_today(p_group);
  if app.peeked(me, p_group, v_date) then
    return jsonb_build_object('source', 'already', 'peeks_left', app.peeks_left(me));
  end if;

  if v_plan = 'ultimate' then
    v_source := 'ultimate';
  elsif v_above > app.setting_int('pro_peek_band_range') then
    raise exception 'beyond_plan';
  elsif v_plan = 'pro' and app.weekly_peeks_used(me) < app.setting_int('pro_peeks_per_week') then
    v_source := 'weekly';
  elsif app.peek_credits(me) > 0 then
    v_source := 'credit';
  else
    raise exception 'no_peeks';
  end if;

  insert into public.peeks (user_id, group_id, question_date, source)
  values (me, p_group, v_date, v_source)
  on conflict (user_id, group_id, question_date) do nothing
  returning id into v_peek;

  if v_peek is not null and v_source = 'credit' then
    insert into public.peek_credit_ledger (user_id, delta, reason, peek_id) values (me, -1, 'spend', v_peek);
  end if;

  return jsonb_build_object('source', v_source, 'peeks_left', app.peeks_left(me));
end;
$$;

revoke execute on function public.start_peek(uuid) from public, anon;
grant execute on function public.start_peek(uuid) to authenticated;

/* ---------------------------------------------------------------- */
/* Faces + power                                                    */
/* ---------------------------------------------------------------- */

-- Up to p_limit answerers of a day (avatar stacks). Never exact MRR.
create or replace function app.day_faces(p_day uuid, p_limit integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path)), '[]'::jsonb)
  from (
    select m.author_id, min(m.created_at) as first_at
    from public.messages m
    where m.day_question_id = p_day and m.kind = 'answer' and m.author_id is not null and m.hidden_at is null
    group by m.author_id
    order by first_at
    limit p_limit
  ) a
  join public.profiles p on p.id = a.author_id;
$$;

-- Answer power: combined ranked MRR (band midpoint unless the author shares exact) of everyone who answered.
create or replace function app.day_power(p_day uuid)
returns bigint
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(sum(app.ranked_mrr(a.author_id)), 0)::bigint
  from (
    select distinct m.author_id
    from public.messages m
    where m.day_question_id = p_day and m.kind = 'answer' and m.author_id is not null and m.hidden_at is null
  ) a;
$$;

create or replace function app.group_faces(p_group uuid, p_limit integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path)), '[]'::jsonb)
  from (
    select m.user_id
    from public.memberships m
    left join public.messages a
      on a.author_id = m.user_id and a.kind = 'answer' and a.day_question_id = app.today_question(p_group)
    where m.group_id = p_group and m.left_at is null
    order by (a.id is null), m.joined_at
    limit p_limit
  ) x
  join public.profiles p on p.id = x.user_id;
$$;

/* ---------------------------------------------------------------- */
/* Reading a group                                                  */
/* ---------------------------------------------------------------- */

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
    'peeks_total', (select count(*) from public.peeks pk where pk.group_id = g.id),
    'today', (
      select jsonb_build_object(
        'id', dq.id,
        'date', dq.question_date,
        'text', dq.text,
        'asked_by', (select nullif(name, '') from public.profiles where id = dq.asked_by_user_id),
        'replies', (select count(*) from public.messages m where m.day_question_id = dq.id and m.kind in ('chat', 'thread_reply') and m.hidden_at is null),
        'peeks', (select count(*) from public.peeks pk where pk.group_id = dq.group_id and pk.question_date = dq.question_date)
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
    'last_read_at', mem.last_read_at,
    'peek', case when app.is_member(me, g.id) then null else jsonb_build_object(
      'state', app.peek_state(me, g.id),
      'plan', app.user_plan(me),
      'peeks_left', app.peeks_left(me),
      'weekly_limit', case when app.user_plan(me) = 'pro' then app.setting_int('pro_peeks_per_week') end,
      'credits', app.peek_credits(me)
    ) end
  ) into result
  from public.groups g
  left join public.group_stats s on s.group_id = g.id
  where g.id = p_group;

  return result;
end;
$$;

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
      'replies', (select count(*) from public.messages m where m.day_question_id = dq.id and m.kind in ('chat', 'thread_reply') and m.hidden_at is null),
      'peeks', (select count(*) from public.peeks pk where pk.group_id = dq.group_id and pk.question_date = dq.question_date),
      'power_cents', app.day_power(dq.id),
      'faces', app.day_faces(dq.id, 3)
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

-- Search one group: questions you can see, and messages only on days you can read.
create or replace function public.group_search(p_group uuid, p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_q text := btrim(coalesce(p_query, ''));
  v_like text;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if char_length(v_q) < 2
    or not (app.is_member(me, p_group) or app.was_moved_from(me, p_group) or coalesce(app.bands_above(me, p_group), 0) > 0) then
    return jsonb_build_object('questions', '[]'::jsonb, 'messages', '[]'::jsonb);
  end if;
  v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  return jsonb_build_object(
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object('id', dq.id, 'date', dq.question_date, 'text', dq.text) order by dq.question_date desc)
      from (
        select * from public.daily_questions
        where group_id = p_group and question_date <= app.group_today(p_group) and text ilike v_like
        order by question_date desc
        limit 20
      ) dq
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(row order by created_at desc)
      from (
        select m.created_at, jsonb_build_object(
          'id', m.id, 'kind', m.kind, 'parent_id', m.parent_id, 'body', m.body, 'created_at', m.created_at,
          'day_id', dq.id, 'date', dq.question_date, 'question', dq.text,
          'author', app.public_author(m.author_id)
        ) as row
        from public.messages m
        join public.daily_questions dq on dq.id = m.day_question_id
        where m.group_id = p_group
          and m.kind in ('answer', 'chat', 'thread_reply')
          and m.deleted_at is null and m.hidden_at is null
          and m.body ilike v_like
          and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
          and app.can_read_day(me, m.day_question_id)
        order by m.created_at desc
        limit 40
      ) hits
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.group_search(uuid, text) from public, anon;
grant execute on function public.group_search(uuid, text) to authenticated;

/* ---------------------------------------------------------------- */
/* Ladder: shared state rule + member faces                         */
/* ---------------------------------------------------------------- */

create or replace function public.my_ladder()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
  v_category text;
  v_rank integer;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  v_plan := app.user_plan(me);
  if v_plan = 'none' or app.user_band(me) is null then
    return jsonb_build_object('category_label', null, 'own', '[]'::jsonb, 'others', '[]'::jsonb);
  end if;

  select primary_category into v_category from public.profiles where id = me;
  v_rank := app.band_rank(app.user_band(me));

  return (
    with rows as (
      select
        g.id,
        app.group_label(g.id) as label,
        b.sort as band_sort,
        (g.category is null or g.category = v_category) as own,
        app.bands_above(me, g.id) as above,
        (select dq.text from public.daily_questions dq where dq.group_id = g.id and dq.question_date = app.group_today(g.id)) as question,
        coalesce(s.answers_today, 0) as answers_today,
        coalesce(s.member_count, 0) as member_count
      from public.groups g
      join public.bands b on b.id = g.band_id
      left join public.group_stats s on s.group_id = g.id
      where app.bands_above(me, g.id) > 0
        and coalesce(s.member_count, 0) > 0
        and not app.is_member(me, g.id)
    ),
    shaped as (
      select r.*, jsonb_build_object(
        'group_id', r.id,
        'label', r.label,
        'bands_above', r.above,
        'question', r.question,
        'answers_today', r.answers_today,
        'member_count', r.member_count,
        'faces', app.group_faces(r.id, 3),
        'state', app.peek_state(me, r.id)
      ) as row
      from rows r
    ),
    empty_bands as (
      select b.sort as band_sort, b.label || ' · ' || coalesce((select c.label from public.categories c where c.slug = v_category), 'All') as label,
        jsonb_build_object(
          'group_id', null,
          'label', b.label || ' · ' || coalesce((select c.label from public.categories c where c.slug = v_category), 'All'),
          'bands_above', app.band_rank(b.id) - v_rank,
          'question', null,
          'answers_today', 0,
          'member_count', 0,
          'faces', '[]'::jsonb,
          'state', 'empty'
        ) as row
      from public.bands b
      where app.band_rank(b.id) > v_rank
        and not exists (select 1 from shaped s where s.own and s.band_sort = b.sort)
    ),
    own_rows as (
      select band_sort, label, row from shaped where own
      union all
      select band_sort, label, row from empty_bands
    )
    select jsonb_build_object(
      'category_label', (select label from public.categories where slug = v_category),
      'own', coalesce((select jsonb_agg(row order by band_sort, label) from own_rows), '[]'::jsonb),
      'others', coalesce((select jsonb_agg(row order by band_sort, label) from shaped where not own), '[]'::jsonb)
    )
  );
end;
$$;

revoke execute on function public.my_ladder() from public, anon;
grant execute on function public.my_ladder() to authenticated;

revoke execute on function
  app.peeks_left(uuid),
  app.peek_state(uuid, uuid),
  app.day_faces(uuid, integer),
  app.day_power(uuid),
  app.group_faces(uuid, integer)
from public, anon, authenticated;
