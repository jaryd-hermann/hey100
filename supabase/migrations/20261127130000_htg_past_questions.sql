-- [PQ] Past questions tab: every question across your groups and the groups above
-- you, by category. Same scope as TLDR (app.tldr_days): nothing from bands below.
-- Locked days carry counts and the question only; opening them goes through peek.

-- Category key: the slug, or '*' for groups open to every category ("· All").
create or replace function app.category_key(p_category text)
returns text
language sql
immutable
as $$
  select coalesce(p_category, '*');
$$;

create or replace function public.past_question_categories()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_primary text;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select primary_category into v_primary from public.profiles where id = me;

  return coalesce((
    select jsonb_agg(jsonb_build_object('key', k.key, 'label', k.label, 'questions', k.n) order by k.rank, k.label)
    from (
      select
        app.category_key(g.category) as key,
        coalesce(c.label, 'All') as label,
        count(*) as n,
        case when g.category is null then 0 when g.category = v_primary then 1 else 2 end as rank
      from app.tldr_days(me, (now() at time zone 'utc')::date - 90) d
      join public.groups g on g.id = d.group_id
      left join public.categories c on c.slug = g.category
      group by 1, 2, 4
    ) k
  ), '[]'::jsonb);
end;
$$;

-- p_sort: recent | answered | power.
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
      select days.*, app.day_power(days.day_id) as power
      from days
      where answers > 0
    ),
    page as (
      select * from ranked
      order by
        case when p_sort = 'answered' then answers end desc nulls last,
        case when p_sort = 'power' then power end desc nulls last,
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
      'faces', app.day_faces(p.day_id, 3)
    ) order by
        case when p_sort = 'answered' then p.answers end desc nulls last,
        case when p_sort = 'power' then p.power end desc nulls last,
        p.question_date desc,
        p.answers desc)
    from page p
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.past_question_categories() from public, anon;
revoke execute on function public.past_questions(text, text, integer, integer) from public, anon;
grant execute on function public.past_question_categories() to authenticated;
grant execute on function public.past_questions(text, text, integer, integer) to authenticated;
revoke execute on function app.category_key(text) from public, anon, authenticated;
