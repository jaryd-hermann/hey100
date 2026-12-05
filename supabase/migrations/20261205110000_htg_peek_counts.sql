-- Peek counts on History and TLDR.
-- A question's peeks = distinct peekers of that group on that day, same as group_days
-- (peeks is unique per user, group, question_date). Counts only, never who (D30).

-- [PQ] History: 'peeks' on each row and a 'peeks' sort (most peeks, then most recent).
create or replace function public.past_questions(
  p_category text,
  p_sort text default 'recent',
  p_offset integer default 0,
  p_limit integer default 20
)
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
    with days as (
      select d.*, g.category,
        (select count(*) from public.messages m where m.day_question_id = d.day_id and m.kind = 'answer' and m.hidden_at is null) as answers
      from app.tldr_days(me, (now() at time zone 'utc')::date - 90) d
      join public.groups g on g.id = d.group_id
      where app.category_key(g.category) = coalesce(p_category, '*')
    ),
    ranked as (
      select days.*,
        app.day_power(days.day_id) as power,
        (select count(*) from public.peeks pk where pk.group_id = days.group_id and pk.question_date = days.question_date) as peeks
      from days
      where answers > 0
    ),
    page as (
      select * from ranked
      order by
        case when p_sort = 'answered' then answers end desc nulls last,
        case when p_sort = 'power' then power end desc nulls last,
        case when p_sort = 'peeks' then peeks end desc nulls last,
        question_date desc,
        answers desc
      offset greatest(coalesce(p_offset, 0), 0)
      limit least(greatest(coalesce(p_limit, 20), 1), 50)
    )
    select jsonb_agg(jsonb_build_object(
      'id', p.day_id,
      'date', p.question_date,
      'text', p.question,
      'group_id', p.group_id,
      'group_label', app.group_label(p.group_id),
      'today', app.group_today(p.group_id),
      'readable', p.readable,
      'mine', p.mine,
      'above', p.above,
      'answers', p.answers,
      'replies', (select count(*) from public.messages m where m.day_question_id = p.day_id and m.kind in ('chat', 'thread_reply') and m.hidden_at is null),
      'power_cents', p.power,
      'peeks', p.peeks,
      'faces', app.day_faces(p.day_id, 3)
    ) order by
        case when p_sort = 'answered' then p.answers end desc nulls last,
        case when p_sort = 'power' then p.power end desc nulls last,
        case when p_sort = 'peeks' then p.peeks end desc nulls last,
        p.question_date desc,
        p.answers desc)
    from page p
  ), '[]'::jsonb);
end;
$$;

-- [R9] TLDR: 'peeks' and 'top_peeked' on questions and answers. Top peeked = the
-- (up to) 3 most-peeked answered questions in this feed's scope and window (ties
-- included), with at least 2 peekers; an answer is top peeked when its question is.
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
        (select coalesce(sum(app.ranked_mrr(z.a)), 0) from (select distinct x.author_id as a from msgs x where x.day_question_id = d.day_id and x.author_id is not null) z) as participant_mrr,
        (select count(*) from public.peeks pk where pk.group_id = d.group_id and pk.question_date = d.question_date) as peeks
      from days d
      join msgs ms on ms.day_question_id = d.day_id
      group by d.day_id, d.group_id, d.question, d.question_date, d.above, d.readable, d.mine, d.eavesdropped
      having count(*) filter (where ms.kind = 'answer') > 0
    ),
    peeked as (
      select q.day_id, q.peeks, q.peeks >= 2 and rank() over (order by q.peeks desc) <= 3 as top_peeked
      from q
    ),
    q_ranked as (
      select q.*, pd.top_peeked,
        q.participant_mrr * case when v_week then power(0.5, greatest(0, (now() at time zone 'utc')::date - q.question_date) / 7.0) else 1 end as score
      from q
      join peeked pd on pd.day_id = q.day_id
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
      select a.*, coalesce(pd.peeks, 0) as peeks, coalesce(pd.top_peeked, false) as top_peeked,
        (coalesce(app.ranked_mrr(a.author_id), 0) + a.reply_mrr + a.reaction_count * 10000)
          * case when v_week then power(0.5, greatest(0, (now() at time zone 'utc')::date - a.question_date) / 7.0) else 1 end as score
      from a
      left join peeked pd on pd.day_id = a.day_id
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
          'peeks', r.peeks,
          'top_peeked', r.top_peeked,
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
          'score', r.score,
          'peeks', r.peeks,
          'top_peeked', r.top_peeked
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
