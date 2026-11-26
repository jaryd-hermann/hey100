-- htg.chat [PW]: `founders_above` counts everyone in every band above (the hero line).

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
  own as (
    select
      count(*) as member_count,
      count(*) >= app.setting_int('combined_mrr_exact_min_members') as exact,
      sum(coalesce(rc.mrr_cents, b.midpoint_cents)) as exact_sum,
      sum(case when m.user_id = p_user then coalesce(rc.mrr_cents, b.midpoint_cents) else b.midpoint_cents end) as mine_plus_midpoints
    from public.memberships m
    join g on g.id = m.group_id
    left join public.revenue_connections rc on rc.user_id = m.user_id
    left join public.bands b on b.id = rc.band_id
    where m.left_at is null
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
  next_up as (
    select b.*
    from public.bands b
    where b.sort > (select bb.sort from public.bands bb join g on g.band_id = bb.id)
    order by b.sort
    limit 3
  ),
  above as (
    select coalesce(jsonb_agg(jsonb_build_object(
             'band_id', b.id,
             'label', b.label,
             'answers_today', coalesce(t.answers_today, 0),
             'founders', coalesce(t.founders, 0),
             'combined_mrr_cents', coalesce(t.combined_mrr_cents, 0),
             'combined_mrr_estimated', coalesce(t.estimated, false)
           ) order by b.sort desc), '[]'::jsonb) as bands
    from next_up b
    left join lateral (
      select sum(s.answers_today) as answers_today,
             sum(s.member_count) as founders,
             sum(s.combined_mrr_cents) as combined_mrr_cents,
             bool_or(s.member_count > 0 and s.member_count < app.setting_int('combined_mrr_exact_min_members')) as estimated
      from public.group_stats s
      join public.groups gr on gr.id = s.group_id
      where gr.band_id = b.id
    ) t on true
  )
  select jsonb_build_object(
    'group_id', g.id,
    'label', app.group_label(g.id),
    'band_id', g.band_id,
    'band_label', (select label from public.bands where id = g.band_id),
    'category_label', (select c.label from public.categories c where c.slug = (select primary_category from public.profiles where id = p_user)),
    'member_count', coalesce(stats.member_count, 0),
    'combined_mrr_cents', coalesce(case when own.exact then own.exact_sum else own.mine_plus_midpoints end, 0),
    'combined_mrr_estimated', not own.exact and own.member_count > 1,
    'answers_today', coalesce(stats.answers_today, 0),
    'members', members.preview,
    'today_question', (
      select dq.text from public.daily_questions dq
      where dq.group_id = g.id and dq.question_date = app.group_today(g.id)
    ),
    'above', above.bands,
    'founders_above', (
      select count(*)::integer
      from public.memberships m
      join public.groups gr on gr.id = m.group_id
      join public.bands b on b.id = gr.band_id
      where m.left_at is null and m.is_primary
        and b.sort > (select bb.sort from public.bands bb where bb.id = g.band_id)
    )
  )
  from g
  left join stats on true
  cross join own
  cross join members
  cross join above;
$$;
