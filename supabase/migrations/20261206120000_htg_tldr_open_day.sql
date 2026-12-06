-- htg.chat: TLDR answer/citation/bookmark taps open the day's question page, not the
-- reply thread, so the question stays in view. Surface question_date everywhere we need it.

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
            'question', d.question, 'question_date', d.question_date,
            'body', m.body, 'readable', true, 'above', d.above, 'mine', d.mine,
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
      limit 20
    ), '[]'::jsonb)
  );
end;
$$;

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
        'question', d.question, 'question_date', d.question_date, 'excerpt', left(m.body, 220),
        'mine', d.mine, 'above', d.above, 'author', app.public_author(m.author_id)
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
    'question_date', dq.question_date,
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
  left join public.daily_questions dq on dq.id = m.day_question_id
  where b.user_id = auth.uid();
$$;
