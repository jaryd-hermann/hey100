-- htg.chat Phase 6 (first cut) [R9][R9c][R9b][R10]: TLDR feed, themes, saved,
-- search and Ask, all scoped in SQL by app.tldr_days (plan §8.1). Ranking is
-- live SQL (plan §8.2 step 4). AI tagging/summaries (steps 2, 3, 5) fill
-- message_themes and tldr_items insights later; Ask retrieves with Postgres
-- full-text until the embeddings + LLM route lands.

/* ---------------------------------------------------------------- */
/* Scope + ranking helpers                                          */
/* ---------------------------------------------------------------- */

-- What a participant counts for in rankings: exact MRR only if they share it, else the band midpoint.
create or replace function app.ranked_mrr(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(case when p.show_exact_mrr then rc.mrr_cents end, b.midpoint_cents, 0)
  from public.profiles p
  left join public.revenue_connections rc on rc.user_id = p.id and rc.status = 'verified'
  left join public.bands b on b.id = rc.band_id
  where p.id = p_user;
$$;

-- How a member is shown on a card: band always, exact MRR only when they opted in.
create or replace function app.public_author(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'avatar_path', p.avatar_path,
    'product_name', pr.name,
    'band_label', b.label,
    'exact_mrr_cents', case when p.show_exact_mrr then rc.mrr_cents end
  )
  from public.profiles p
  left join public.products pr on pr.user_id = p.id
  left join public.revenue_connections rc on rc.user_id = p.id and rc.status = 'verified'
  left join public.bands b on b.id = rc.band_id
  where p.id = p_user;
$$;

-- Days a user's TLDR may draw from: their groups (and groups they moved from) plus every group above.
-- `readable` is the chat's own rule; unreadable days only ever contribute counts, questions and short teasers.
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
    exists (select 1 from public.eavesdrops e where e.user_id = p_user and e.group_id = dq.group_id)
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

create or replace function app.tldr_since(p_period text)
returns date
language sql
stable
as $$
  select case when p_period = 'week' then (now() at time zone 'utc')::date - 6 end;
$$;

/* ---------------------------------------------------------------- */
/* [R9] Feed                                                        */
/* ---------------------------------------------------------------- */

create or replace function public.tldr_feed(p_period text default 'week', p_theme text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_since date := app.tldr_since(p_period);
  v_week boolean := p_period = 'week';
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if app.user_plan(me) = 'none' or app.user_band(me) is null then
    return jsonb_build_object('questions', '[]'::jsonb, 'answers', '[]'::jsonb, 'insights', '[]'::jsonb);
  end if;

  return (
    with days as (
      select * from app.tldr_days(me, v_since)
    ),
    msgs as (
      select m.id, m.day_question_id, m.author_id, m.kind, m.parent_id, m.body, m.created_at
      from public.messages m
      join days d on d.day_id = m.day_question_id
      where m.deleted_at is null
        and m.hidden_at is null
        and m.kind in ('answer', 'thread_reply', 'chat')
        and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
        and (p_theme is null or exists (
          select 1 from public.message_themes t where t.message_id = coalesce(m.parent_id, m.id) and t.theme = p_theme
        ))
    ),
    q as (
      select
        d.*,
        count(*) filter (where ms.kind = 'answer') as answers,
        count(*) filter (where ms.kind <> 'answer') as replies,
        (select coalesce(sum(app.ranked_mrr(z.a)), 0) from (select distinct x.author_id as a from msgs x where x.day_question_id = d.day_id and x.author_id is not null) z) as participant_mrr
      from days d
      join msgs ms on ms.day_question_id = d.day_id
      group by d.day_id, d.group_id, d.question, d.question_date, d.above, d.readable, d.mine, d.eavesdropped
      having count(*) filter (where ms.kind = 'answer') > 0
    ),
    q_ranked as (
      select q.*,
        q.participant_mrr * case when v_week then power(0.5, greatest(0, (now() at time zone 'utc')::date - q.question_date) / 7.0) else 1 end as score
      from q
    ),
    a as (
      select
        ms.id, ms.body, ms.author_id, ms.created_at,
        d.day_id, d.group_id, d.question, d.question_date, d.above, d.readable, d.mine, d.eavesdropped,
        (select coalesce(sum(app.ranked_mrr(z.r)), 0)
           from (select distinct x.author_id as r from msgs x where x.parent_id = ms.id and x.author_id is not null and x.author_id <> ms.author_id) z) as reply_mrr,
        (select count(*) from msgs x where x.parent_id = ms.id) as reply_count,
        (select count(*) from public.reactions rx where rx.message_id = ms.id) as reaction_count
      from msgs ms
      join days d on d.day_id = ms.day_question_id
      where ms.kind = 'answer'
        and (d.readable or d.above > 0)
    ),
    a_ranked as (
      select a.*,
        (coalesce(app.ranked_mrr(a.author_id), 0) + a.reply_mrr + a.reaction_count * 10000)
          * case when v_week then power(0.5, greatest(0, (now() at time zone 'utc')::date - a.question_date) / 7.0) else 1 end as score
      from a
    ),
    ins as (
      select t.*, th.label as theme_label,
        t.group_id is not null and app.is_member(me, t.group_id) as yours,
        t.group_id is not null and exists (select 1 from public.eavesdrops e where e.user_id = me and e.group_id = t.group_id) as eavesdropped
      from public.tldr_items t
      left join public.themes th on th.slug = t.theme
      where t.kind in ('group_insight', 'theme_insight')
        and (not v_week or t.period = 'week')
        and (p_theme is null or t.theme = p_theme)
        and (
          t.group_id is null
          or app.is_member(me, t.group_id)
          or (app.user_plan(me) = 'ultimate' and exists (select 1 from public.eavesdrops e where e.user_id = me and e.group_id = t.group_id))
        )
    )
    select jsonb_build_object(
      'questions', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day_id', r.day_id,
          'group_id', r.group_id,
          'label', app.group_label(r.group_id),
          'question', r.question,
          'question_date', r.question_date,
          'answers', r.answers,
          'replies', r.replies,
          'participant_mrr_cents', r.participant_mrr,
          'above', r.above,
          'readable', r.readable,
          'mine', r.mine,
          'eavesdropped', r.eavesdropped,
          'score', r.score,
          'avatars', (
            select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path)), '[]'::jsonb)
            from (
              select x.author_id, min(x.created_at) as first_at from msgs x
              where x.day_question_id = r.day_id and x.kind = 'answer' and x.author_id is not null
              group by x.author_id order by first_at limit 3
            ) f
            join public.profiles p on p.id = f.author_id
          )
        ) order by r.score desc)
        from (select * from q_ranked order by score desc limit 20) r
      ), '[]'::jsonb),
      'answers', coalesce((
        select jsonb_agg(jsonb_build_object(
          'message_id', r.id,
          'day_id', r.day_id,
          'group_id', r.group_id,
          'label', app.group_label(r.group_id),
          'question', r.question,
          'question_date', r.question_date,
          'body', case when r.readable then r.body else left(r.body, 140) end,
          'truncated', not r.readable and char_length(r.body) > 140,
          'readable', r.readable,
          'above', r.above,
          'mine', r.mine,
          'eavesdropped', r.eavesdropped,
          'author', app.public_author(r.author_id),
          'reply_mrr_cents', r.reply_mrr,
          'reply_count', r.reply_count,
          'reaction_count', r.reaction_count,
          'score', r.score
        ) order by r.score desc)
        from (select * from a_ranked order by score desc limit 20) r
      ), '[]'::jsonb),
      'insights', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', i.id,
          'kind', i.kind,
          'text', i.text,
          'detail', i.excerpt,
          'theme', i.theme,
          'theme_label', i.theme_label,
          'group_id', i.group_id,
          'label', case when i.group_id is not null then app.group_label(i.group_id) end,
          'yours', i.yours,
          'eavesdropped', i.eavesdropped,
          'answer_count', i.answer_count,
          'score', i.rank_score
        ) order by i.yours desc, i.rank_score desc)
        from (select * from ins order by period_end desc, rank_score desc limit 10) i
      ), '[]'::jsonb)
    )
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* [R9c] Themes                                                     */
/* ---------------------------------------------------------------- */

-- Theme counts are aggregate across groups (plan §8.1 allows aggregates); insights follow tldr_items.
create or replace function public.tldr_themes(p_period text default 'week')
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(row order by (row ->> 'hot')::boolean desc, (row ->> 'answers')::integer desc, (row ->> 'sort')::integer), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'slug', th.slug,
      'label', th.label,
      'blurb', th.blurb,
      'color', th.color,
      'sort', th.sort,
      'answers', stats.answers,
      'groups', stats.groups,
      'hot', coalesce((select ts.hot from public.theme_stats ts where ts.theme = th.slug order by ts.period_start desc limit 1), false),
      'insight', coalesce(
        (select t.text from public.tldr_items t where t.kind = 'theme_insight' and t.theme = th.slug order by t.period_end desc, t.rank_score desc limit 1),
        (select ts.insight from public.theme_stats ts where ts.theme = th.slug order by ts.period_start desc limit 1)
      )
    ) as row
    from public.themes th
    cross join lateral (
      select count(distinct m.id) as answers, count(distinct m.group_id) as groups
      from public.message_themes mt
      join public.messages m on m.id = mt.message_id
      where mt.theme = th.slug
        and m.deleted_at is null and m.hidden_at is null
        and (app.tldr_since(p_period) is null or m.created_at >= app.tldr_since(p_period))
    ) stats
    where auth.uid() is not null and (stats.answers > 0 or exists (select 1 from public.tldr_items t where t.kind = 'theme_insight' and t.theme = th.slug))
  ) themed;
$$;

/* ---------------------------------------------------------------- */
/* [R9b] Saved                                                      */
/* ---------------------------------------------------------------- */

create or replace function public.my_bookmarks()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'message_id', b.message_id,
    'group_id', b.group_id,
    'label', coalesce(b.snapshot ->> 'group_label', case when b.group_id is not null then app.group_label(b.group_id) end),
    'question', b.snapshot ->> 'question',
    'body', b.snapshot ->> 'body',
    'removed', m.id is null or m.deleted_at is not null,
    'mine', b.group_id is not null and app.is_member(auth.uid(), b.group_id),
    'above', coalesce(app.bands_above(auth.uid(), b.group_id), 0) > 0,
    'eavesdropped', exists (select 1 from public.eavesdrops e where e.user_id = auth.uid() and e.group_id = b.group_id),
    'author', case when (b.snapshot ->> 'author_id') is not null then app.public_author((b.snapshot ->> 'author_id')::uuid) end,
    'created_at', b.created_at
  ) order by b.created_at desc), '[]'::jsonb)
  from public.bookmarks b
  left join public.messages m on m.id = b.message_id
  where b.user_id = auth.uid();
$$;

/* ---------------------------------------------------------------- */
/* Search (feed + Saved)                                            */
/* ---------------------------------------------------------------- */

create or replace function app.loose_query(p_text text)
returns tsquery
language sql
stable
as $$
  -- Any meaningful word matches, so short natural questions still find answers.
  select case when string_agg(lexeme, ' | ') is null then null else to_tsquery('english', string_agg(lexeme, ' | ')) end
  from unnest(to_tsvector('english', coalesce(p_text, '')));
$$;

create or replace function public.tldr_search(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  q tsquery := app.loose_query(p_query);
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if q is null or app.user_plan(me) = 'none' then
    return jsonb_build_object('answers', '[]'::jsonb, 'questions', '[]'::jsonb, 'saved', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'answers', coalesce((
      select jsonb_agg(row order by rank desc)
      from (
        select ts_rank(to_tsvector('english', m.body || ' ' || d.question), q) as rank,
          jsonb_build_object(
            'message_id', m.id, 'day_id', d.day_id, 'group_id', d.group_id, 'label', app.group_label(d.group_id),
            'question', d.question, 'body', m.body, 'readable', true, 'above', d.above, 'mine', d.mine,
            'eavesdropped', d.eavesdropped, 'author', app.public_author(m.author_id)
          ) as row
        from app.tldr_days(me, null) d
        join public.messages m on m.day_question_id = d.day_id
        where d.readable
          and m.kind in ('answer', 'thread_reply')
          and m.deleted_at is null and m.hidden_at is null
          and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
          and to_tsvector('english', m.body || ' ' || d.question) @@ q
        order by rank desc
        limit 25
      ) hits
    ), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(row)
      from (
        select jsonb_build_object(
          'day_id', d.day_id, 'group_id', d.group_id, 'label', app.group_label(d.group_id), 'question', d.question,
          'question_date', d.question_date, 'above', d.above, 'readable', d.readable, 'mine', d.mine
        ) as row
        from app.tldr_days(me, null) d
        where to_tsvector('english', d.question) @@ q
        order by ts_rank(to_tsvector('english', d.question), q) desc
        limit 10
      ) hits
    ), '[]'::jsonb),
    'saved', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'message_id', b.message_id, 'group_id', b.group_id,
        'label', b.snapshot ->> 'group_label', 'question', b.snapshot ->> 'question', 'body', b.snapshot ->> 'body'
      ))
      from public.bookmarks b
      where b.user_id = me
        and to_tsvector('english', coalesce(b.snapshot ->> 'body', '') || ' ' || coalesce(b.snapshot ->> 'question', '')) @@ q
    ), '[]'::jsonb)
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* [R10] Ask                                                        */
/* ---------------------------------------------------------------- */

create or replace function public.tldr_usage()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'plan', app.user_plan(auth.uid()),
    'used', (select count(*) from public.tldr_asks where user_id = auth.uid() and created_at >= date_trunc('month', now())),
    'limit', case when app.user_plan(auth.uid()) = 'member' then app.setting_int('member_asks_per_month') end
  )
  where auth.uid() is not null;
$$;

-- Retrieval over what the asker can read, cited. Never cites a message outside tldr_days(readable).
create or replace function public.tldr_ask(p_question text, p_conversation uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
  v_question text := btrim(coalesce(p_question, ''));
  q tsquery;
  v_conversation uuid := p_conversation;
  v_citations jsonb;
  v_count integer;
  v_peek jsonb;
  v_answer text;
  v_suggestions jsonb;
  v_used integer;
  v_limit integer;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  v_plan := app.user_plan(me);
  if v_plan = 'none' or app.user_band(me) is null then
    raise exception 'plan_required' using errcode = '42501';
  end if;
  if char_length(v_question) not between 3 and 1000 then
    raise exception 'bad_length' using errcode = 'P0001';
  end if;

  v_used := (select count(*) from public.tldr_asks where user_id = me and created_at >= date_trunc('month', now()));
  v_limit := case when v_plan = 'member' then app.setting_int('member_asks_per_month') end;
  if v_limit is not null and v_used >= v_limit then
    raise exception 'ask_quota' using errcode = 'P0001';
  end if;

  if v_conversation is null then
    insert into public.tldr_conversations (user_id, title) values (me, left(v_question, 60)) returning id into v_conversation;
  elsif not exists (select 1 from public.tldr_conversations where id = v_conversation and user_id = me) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  q := app.loose_query(v_question);

  select coalesce(jsonb_agg(row order by rank desc), '[]'::jsonb), count(*)
  into v_citations, v_count
  from (
    select ts_rank(to_tsvector('english', m.body || ' ' || d.question), q) as rank,
      jsonb_build_object(
        'message_id', m.id, 'day_id', d.day_id, 'group_id', d.group_id, 'label', app.group_label(d.group_id),
        'question', d.question, 'excerpt', left(m.body, 220), 'mine', d.mine, 'above', d.above,
        'author', app.public_author(m.author_id)
      ) as row
    from app.tldr_days(me, null) d
    join public.messages m on m.day_question_id = d.day_id
    where q is not null
      and d.readable
      and m.kind in ('answer', 'thread_reply')
      and m.deleted_at is null and m.hidden_at is null
      and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
      and to_tsvector('english', m.body || ' ' || d.question) @@ q
    order by rank desc
    limit 5
  ) hits;

  -- A group above with matching answers the asker can't read becomes a Peek suggestion (counts only).
  select jsonb_build_object('kind', 'peek', 'group_id', d.group_id, 'label', app.group_label(d.group_id))
  into v_peek
  from app.tldr_days(me, null) d
  join public.messages m on m.day_question_id = d.day_id
  where q is not null and not d.readable and d.above > 0
    and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
    and to_tsvector('english', m.body || ' ' || d.question) @@ q
  group by d.group_id, d.above
  order by count(*) desc, d.above
  limit 1;

  v_answer := case
    when v_count = 0 then 'Nothing in the chats you can read covers this yet. Ask your group and it could be tomorrow''s question.'
    when v_count = 1 then 'One founder you can read talked about this. Here''s what they said.'
    else v_count || ' founders you can read talked about this. Here''s what they said.'
  end;
  v_suggestions := jsonb_build_array(jsonb_build_object('kind', 'ask_group', 'text', v_question))
    || case when v_peek is not null then jsonb_build_array(v_peek) else '[]'::jsonb end;

  insert into public.tldr_asks (conversation_id, user_id, question, answer, citations, suggestions)
  values (v_conversation, me, v_question, v_answer, v_citations, v_suggestions);

  return jsonb_build_object(
    'conversation_id', v_conversation,
    'answer', v_answer,
    'citations', v_citations,
    'suggestions', v_suggestions,
    'asks_left', case when v_limit is null then null else greatest(0, v_limit - v_used - 1) end
  );
end;
$$;

revoke all on function
  app.ranked_mrr(uuid), app.public_author(uuid), app.tldr_days(uuid, date)
from public;

revoke all on function
  public.tldr_feed(text, text), public.tldr_themes(text), public.my_bookmarks(),
  public.tldr_search(text), public.tldr_usage(), public.tldr_ask(text, uuid)
from public, anon;

grant execute on function
  public.tldr_feed(text, text), public.tldr_themes(text), public.my_bookmarks(),
  public.tldr_search(text), public.tldr_usage(), public.tldr_ask(text, uuid)
to authenticated;
