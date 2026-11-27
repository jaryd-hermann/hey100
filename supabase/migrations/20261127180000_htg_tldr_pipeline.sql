-- Plan §8.2 / §8.4: the AI half of TLDR. The web crons (service role) tag, embed,
-- summarise and mark hot themes; Ask retrieves and cites through user-scoped RPCs,
-- so the model never sees or cites anything outside app.tldr_days(readable).
-- Ranking stays live in tldr_feed (D29, D36).

-- Messages the tagger has looked at, including ones it found no theme for.
create table app.tldr_tagged (
  message_id uuid primary key references public.messages (id) on delete cascade,
  tagged_at timestamptz not null default now()
);

/* ---------------------------------------------------------------- */
/* Nightly: tag                                                     */
/* ---------------------------------------------------------------- */

create or replace function public.admin_tldr_untagged(p_limit integer default 50)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'question', x.question, 'body', x.body) order by x.created_at), '[]'::jsonb)
  from (
    select m.id, m.kind, dq.text as question, left(m.body, 1200) as body, m.created_at
    from public.messages m
    join public.daily_questions dq on dq.id = m.day_question_id
    where m.kind in ('answer', 'thread_reply')
      and m.deleted_at is null and m.hidden_at is null
      and char_length(btrim(coalesce(m.body, ''))) >= 8
      and m.created_at >= now() - interval '30 days'
      and not exists (select 1 from app.tldr_tagged t where t.message_id = m.id)
    order by m.created_at
    limit least(greatest(p_limit, 1), 200)
  ) x;
$$;

-- p_rows: [{message_id, themes: [{theme, subtopic, confidence}]}]. Unknown themes are dropped.
create or replace function public.admin_tldr_save_tags(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_count integer;
begin
  insert into public.message_themes (message_id, theme, subtopic, confidence)
  select (r ->> 'message_id')::uuid, t ->> 'theme', left(nullif(btrim(t ->> 'subtopic'), ''), 60),
    least(1, greatest(0, coalesce((t ->> 'confidence')::real, 0.5)))
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  cross join lateral (select * from jsonb_array_elements(coalesce(r -> 'themes', '[]'::jsonb)) limit 3) th(t)
  where exists (select 1 from public.themes where slug = t ->> 'theme')
    and exists (select 1 from public.messages where id = (r ->> 'message_id')::uuid)
  on conflict (message_id, theme) do update set subtopic = excluded.subtopic, confidence = excluded.confidence;
  get diagnostics v_count = row_count;

  insert into app.tldr_tagged (message_id)
  select (r ->> 'message_id')::uuid
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where exists (select 1 from public.messages where id = (r ->> 'message_id')::uuid)
  on conflict do nothing;
  return v_count;
end;
$$;

/* ---------------------------------------------------------------- */
/* Nightly + every 3h: embed                                        */
/* ---------------------------------------------------------------- */

create or replace function public.admin_tldr_unembedded(p_limit integer default 100)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'text', x.text) order by x.created_at), '[]'::jsonb)
  from (
    select m.id, left(dq.text || E'\n' || m.body, 4000) as text, m.created_at
    from public.messages m
    join public.daily_questions dq on dq.id = m.day_question_id
    where m.kind in ('answer', 'thread_reply')
      and m.deleted_at is null and m.hidden_at is null
      and char_length(btrim(coalesce(m.body, ''))) >= 8
      and not exists (select 1 from public.message_embeddings e where e.message_id = m.id)
    order by m.created_at desc
    limit least(greatest(p_limit, 1), 500)
  ) x;
$$;

-- p_rows: [{message_id, embedding: number[1536]}]
create or replace function public.admin_tldr_save_embeddings(p_model text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, app, extensions
as $$
declare
  v_count integer;
begin
  insert into public.message_embeddings (message_id, embedding, model)
  select (r ->> 'message_id')::uuid, (r ->> 'embedding')::extensions.vector, p_model
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  where exists (select 1 from public.messages where id = (r ->> 'message_id')::uuid)
  on conflict (message_id) do update set embedding = excluded.embedding, model = excluded.model, created_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

/* ---------------------------------------------------------------- */
/* Nightly: summarise                                               */
/* ---------------------------------------------------------------- */

-- Group insights: each group × theme with ≥3 answers this week; bodies go to the model
-- and the insight is shown only to members and Ultimate eavesdroppers (tldr_feed).
-- Theme insights cross groups and bands, so they get counts and subtopics only, never bodies (D36).
create or replace function public.admin_tldr_insight_inputs()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with base as (
    select m.id, m.group_id, m.author_id, m.body, mt.theme, mt.subtopic
    from public.messages m
    join public.message_themes mt on mt.message_id = m.id
    where m.kind = 'answer'
      and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '7 days'
  )
  select jsonb_build_object(
    'period_start', (now() at time zone 'utc')::date - 6,
    'period_end', (now() at time zone 'utc')::date,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_id', g.group_id, 'label', app.group_label(g.group_id), 'theme', g.theme,
        'messages', (
          select jsonb_agg(jsonb_build_object('id', b.id, 'body', left(b.body, 600)))
          from (select * from base b2 where b2.group_id = g.group_id and b2.theme = g.theme limit 30) b
        )
      ))
      from (select group_id, theme from base group by group_id, theme having count(*) >= 3) g
    ), '[]'::jsonb),
    'themes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'theme', t.theme, 'label', th.label, 'answers', t.answers, 'groups', t.groups,
        'subtopics', (
          select jsonb_agg(s.subtopic order by s.n desc)
          from (select b.subtopic, count(*) as n from base b where b.theme = t.theme and b.subtopic is not null group by b.subtopic order by n desc limit 12) s
        )
      ))
      from (select theme, count(*) as answers, count(distinct group_id) as groups from base group by theme having count(*) >= 3) t
      join public.themes th on th.slug = t.theme
    ), '[]'::jsonb)
  );
$$;

-- p_rows: [{kind: 'group_insight'|'theme_insight', group_id?, theme, text, message_ids?: uuid[]}]
-- Replaces this week's insight for the same (kind, group, theme). Cited ids must be answers
-- from that group and theme this week, else they are dropped.
create or replace function public.admin_tldr_save_insights(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r jsonb;
  v_start date := (now() at time zone 'utc')::date - 6;
  v_end date := (now() at time zone 'utc')::date;
  v_kind text;
  v_group uuid;
  v_theme text;
  v_text text;
  v_ids uuid[];
  v_count integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_kind := r ->> 'kind';
    v_group := nullif(r ->> 'group_id', '')::uuid;
    v_theme := r ->> 'theme';
    v_text := btrim(coalesce(r ->> 'text', ''));
    continue when v_kind not in ('group_insight', 'theme_insight')
      or char_length(v_text) not between 10 and 400
      or not exists (select 1 from public.themes where slug = v_theme)
      or (v_kind = 'group_insight' and v_group is null);
    if v_kind = 'theme_insight' then
      v_group := null;
    end if;

    select coalesce(array_agg(m.id), '{}') into v_ids
    from public.messages m
    join public.message_themes mt on mt.message_id = m.id and mt.theme = v_theme
    where v_group is not null
      and m.group_id = v_group
      and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '7 days'
      and m.id in (select (jsonb_array_elements_text(coalesce(r -> 'message_ids', '[]'::jsonb)))::uuid);

    delete from public.tldr_items t
    where t.kind = v_kind and t.period = 'week' and t.theme = v_theme
      and t.group_id is not distinct from v_group and t.period_start = v_start;

    insert into public.tldr_items (kind, period, group_id, theme, text, rank_score, participant_mrr_cents, answer_count, source_message_ids, period_start, period_end)
    select v_kind, 'week', v_group, v_theme, v_text,
      coalesce(sum(app.ranked_mrr(a.author_id)), 0), coalesce(sum(app.ranked_mrr(a.author_id)), 0),
      case when v_kind = 'theme_insight' then coalesce((r ->> 'answers')::integer, 0) else cardinality(v_ids) end,
      v_ids, v_start, v_end
    from (select distinct author_id from public.messages where id = any (v_ids) and author_id is not null) a;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

/* ---------------------------------------------------------------- */
/* Nightly: hot                                                     */
/* ---------------------------------------------------------------- */

-- HOT: week-over-week answers grow >50% and the theme spans ≥2 groups this week.
create or replace function public.admin_tldr_hot()
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_start date := (now() at time zone 'utc')::date - 6;
begin
  insert into public.theme_stats (theme, period_start, period_end, answer_count, group_count, hot)
  select th.slug, v_start, v_start + 6, cur.answers, cur.groups,
    cur.groups >= 2 and cur.answers >= 3 and cur.answers > prev.answers * 1.5
  from public.themes th
  cross join lateral (
    select count(distinct m.id)::integer as answers, count(distinct m.group_id)::integer as groups
    from public.message_themes mt join public.messages m on m.id = mt.message_id
    where mt.theme = th.slug and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '7 days'
  ) cur
  cross join lateral (
    select count(distinct m.id)::integer as answers
    from public.message_themes mt join public.messages m on m.id = mt.message_id
    where mt.theme = th.slug and m.kind = 'answer' and m.deleted_at is null and m.hidden_at is null
      and m.created_at >= now() - interval '14 days' and m.created_at < now() - interval '7 days'
  ) prev
  on conflict (theme, period_start) do update
    set period_end = excluded.period_end, answer_count = excluded.answer_count,
        group_count = excluded.group_count, hot = excluded.hot;

  return (
    select coalesce(jsonb_agg(theme), '[]'::jsonb) from public.theme_stats where period_start = v_start and hot
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* [R10] Ask: prepare (retrieve) + finish (cite, persist, count)    */
/* ---------------------------------------------------------------- */

create or replace function app.tldr_ask_gate(p_user uuid, p_question text)
returns integer
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_plan text := app.user_plan(p_user);
  v_limit integer;
begin
  if p_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if v_plan = 'none' or app.user_band(p_user) is null then
    raise exception 'plan_required' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_question, ''))) not between 3 and 1000 then
    raise exception 'bad_length' using errcode = 'P0001';
  end if;
  v_limit := case when v_plan = 'member' then app.setting_int('member_asks_per_month') end;
  if v_limit is null then
    return null;
  end if;
  if (select count(*) from public.tldr_asks where user_id = p_user and created_at >= date_trunc('month', now())) >= v_limit then
    raise exception 'ask_quota' using errcode = 'P0001';
  end if;
  return v_limit - (select count(*) from public.tldr_asks where user_id = p_user and created_at >= date_trunc('month', now()))::integer;
end;
$$;

-- Up to 24 readable sources (semantic when an embedding is passed, plus full text), the
-- asker's visible insights, and the last turns of the conversation. Doesn't count an ask.
create or replace function public.tldr_ask_prepare(p_question text, p_conversation uuid default null, p_embedding text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, extensions
as $$
declare
  me uuid := auth.uid();
  v_left integer := app.tldr_ask_gate(me, p_question);
  q tsquery := app.loose_query(p_question);
  v_vec extensions.vector := case when p_embedding is not null then p_embedding::extensions.vector end;
begin
  if p_conversation is not null and not exists (select 1 from public.tldr_conversations where id = p_conversation and user_id = me) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'asks_left', v_left,
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'message_id', s.id, 'label', app.group_label(s.group_id), 'question', s.question, 'body', left(s.body, 700),
        'author', split_part(coalesce(p.name, 'A founder'), ' ', 1), 'mine', s.mine
      ) order by s.score)
      from (
        select * from (
          select m.id, m.author_id, m.body, d.group_id, d.question, d.mine,
            least(
              case when v_vec is not null then (select e.embedding <=> v_vec from public.message_embeddings e where e.message_id = m.id) end,
              case when q is not null and to_tsvector('english', m.body || ' ' || d.question) @@ q
                then 1 - ts_rank(to_tsvector('english', m.body || ' ' || d.question), q) end
            ) as score
          from app.tldr_days(me, null) d
          join public.messages m on m.day_question_id = d.day_id
          where d.readable
            and m.kind in ('answer', 'thread_reply')
            and m.deleted_at is null and m.hidden_at is null
            and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
        ) scored
        where scored.score is not null
        order by scored.score
        limit 24
      ) s
      left join public.profiles p on p.id = s.author_id
    ), '[]'::jsonb),
    'insights', coalesce((
      select jsonb_agg(jsonb_build_object('text', t.text, 'theme', t.theme, 'label', case when t.group_id is not null then app.group_label(t.group_id) end))
      from (
        select t.* from public.tldr_items t
        where t.kind in ('group_insight', 'theme_insight') and t.period = 'week'
          and (t.group_id is null or app.is_member(me, t.group_id)
            or (app.user_plan(me) = 'ultimate' and exists (select 1 from public.eavesdrops e where e.user_id = me and e.group_id = t.group_id)))
        order by t.period_end desc, t.rank_score desc limit 8
      ) t
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('question', h.question, 'answer', h.answer) order by h.created_at)
      from (select * from public.tldr_asks a where a.conversation_id = p_conversation and a.user_id = me order by a.created_at desc limit 3) h
    ), '[]'::jsonb)
  );
end;
$$;

-- Persists one ask. Citations are rebuilt here from ids the asker can read; anything else is dropped.
create or replace function public.tldr_ask_finish(p_question text, p_answer text, p_message_ids uuid[], p_conversation uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_question text := btrim(coalesce(p_question, ''));
  v_left integer := app.tldr_ask_gate(me, v_question);
  v_conversation uuid := p_conversation;
  v_answer text := left(btrim(coalesce(p_answer, '')), 4000);
  q tsquery := app.loose_query(v_question);
  v_citations jsonb;
  v_peek jsonb;
  v_suggestions jsonb;
begin
  if v_conversation is null then
    insert into public.tldr_conversations (user_id, title) values (me, left(v_question, 60)) returning id into v_conversation;
  elsif not exists (select 1 from public.tldr_conversations where id = v_conversation and user_id = me) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if v_answer = '' then
    v_answer := 'Nothing in the chats you can read covers this yet. Ask your group and it could be tomorrow''s question.';
  end if;

  select coalesce(jsonb_agg(row order by ord), '[]'::jsonb)
  into v_citations
  from (
    select distinct on (m.id) ids.ord,
      jsonb_build_object(
        'message_id', m.id, 'day_id', d.day_id, 'group_id', d.group_id, 'label', app.group_label(d.group_id),
        'question', d.question, 'excerpt', left(m.body, 220), 'mine', d.mine, 'above', d.above,
        'author', app.public_author(m.author_id)
      ) as row
    from unnest(coalesce(p_message_ids, '{}')) with ordinality ids(id, ord)
    join public.messages m on m.id = ids.id
    join app.tldr_days(me, null) d on d.day_id = m.day_question_id
    where d.readable
      and m.kind in ('answer', 'thread_reply')
      and m.deleted_at is null and m.hidden_at is null
      and (m.author_id is null or not app.is_blocked_pair(me, m.author_id))
    order by m.id, ids.ord
    limit 8
  ) c;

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

  v_suggestions := jsonb_build_array(jsonb_build_object('kind', 'ask_group', 'text', v_question))
    || case when v_peek is not null then jsonb_build_array(v_peek) else '[]'::jsonb end;

  insert into public.tldr_asks (conversation_id, user_id, question, answer, citations, suggestions)
  values (v_conversation, me, v_question, v_answer, v_citations, v_suggestions);

  return jsonb_build_object(
    'conversation_id', v_conversation,
    'answer', v_answer,
    'citations', v_citations,
    'suggestions', v_suggestions,
    'asks_left', case when v_left is null then null else greatest(0, v_left - 1) end
  );
end;
$$;

revoke all on function
  public.admin_tldr_untagged(integer), public.admin_tldr_save_tags(jsonb),
  public.admin_tldr_unembedded(integer), public.admin_tldr_save_embeddings(text, jsonb),
  public.admin_tldr_insight_inputs(), public.admin_tldr_save_insights(jsonb), public.admin_tldr_hot(),
  app.tldr_ask_gate(uuid, text),
  public.tldr_ask_prepare(text, uuid, text), public.tldr_ask_finish(text, text, uuid[], uuid)
from public, anon, authenticated;

grant execute on function
  public.admin_tldr_untagged(integer), public.admin_tldr_save_tags(jsonb),
  public.admin_tldr_unembedded(integer), public.admin_tldr_save_embeddings(text, jsonb),
  public.admin_tldr_insight_inputs(), public.admin_tldr_save_insights(jsonb), public.admin_tldr_hot()
to service_role;

grant execute on function public.tldr_ask_prepare(text, uuid, text), public.tldr_ask_finish(text, text, uuid[], uuid)
to authenticated;
