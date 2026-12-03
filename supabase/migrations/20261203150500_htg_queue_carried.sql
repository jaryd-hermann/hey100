-- question_queue: carried rows (D47) don't count as your ask for the day, and say so.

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
      where group_id = p_group and for_date = d and author_user_id = me and source = 'member' and not carry_over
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
          'carried', c.carry_over,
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
