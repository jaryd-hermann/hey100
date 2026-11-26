-- htg.chat [R2] "You're in" ladder: founders and combined MRR per band above.
-- Band totals add up group_stats rows, so every group keeps its D18 rule
-- (band midpoints until it is big enough that no member's MRR can be read).

create or replace function app.placement_summary(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with g as (
    select gr.*
    from public.memberships m
    join public.groups gr on gr.id = m.group_id
    where m.user_id = p_user and m.is_primary and m.left_at is null
  ),
  stats as (
    select s.* from public.group_stats s join g on g.id = s.group_id
  ),
  members as (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path)
                              order by m.joined_at), '[]'::jsonb) as preview
    from (
      select m.user_id, m.joined_at
      from public.memberships m join g on g.id = m.group_id
      where m.left_at is null
      order by m.joined_at
      limit 5
    ) m
    join public.profiles p on p.id = m.user_id
  ),
  above as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'band_id', b.id,
             'label', b.label,
             'answers_today', coalesce(t.answers_today, 0),
             'founders', coalesce(t.founders, 0),
             'combined_mrr_cents', coalesce(t.combined_mrr_cents, 0)
           ) order by b.sort desc), '[]'::jsonb) as bands
    from public.bands b
    left join lateral (
      select sum(s.answers_today) as answers_today,
             sum(s.member_count) as founders,
             sum(s.combined_mrr_cents) as combined_mrr_cents
      from public.group_stats s
      join public.groups gr on gr.id = s.group_id
      where gr.band_id = b.id
    ) t on true
    where b.sort > (select bb.sort from public.bands bb join g on g.band_id = bb.id)
  )
  select jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'band_label', (select label from public.bands where id = g.band_id),
    'category_label', (select c.label from public.categories c where c.slug = (select primary_category from public.profiles where id = p_user)),
    'member_count', coalesce(stats.member_count, 0),
    'combined_mrr_cents', coalesce(stats.combined_mrr_cents, 0),
    'answers_today', coalesce(stats.answers_today, 0),
    'members', members.preview,
    'today_question', (
      select dq.text from public.daily_questions dq
      where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
    ),
    'above', above.bands
  )
  from g
  left join stats on true
  cross join members
  cross join above;
$$;
