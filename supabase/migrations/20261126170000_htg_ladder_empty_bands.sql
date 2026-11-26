-- htg.chat D27: the ladder always shows every band above you in your category.
-- Bands with no founders yet come back as locked placeholder rows (state 'empty').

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
  v_answered boolean;
  v_peeks_left integer;
  v_range integer := app.setting_int('pro_peek_band_range');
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
  v_answered := app.has_answered_any_today(me);
  v_peeks_left := app.peek_credits(me)
    + case when v_plan = 'pro' then greatest(0, app.setting_int('pro_peeks_per_week') - app.weekly_peeks_used(me)) else 0 end;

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
        coalesce(s.member_count, 0) as member_count,
        exists (select 1 from public.eavesdrops e where e.user_id = me and e.group_id = g.id) as eavesdropping,
        app.peeked(me, g.id, app.group_today(g.id)) as peeked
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
        'state', case
          when v_plan = 'ultimate' and r.eavesdropping then 'eavesdropping'
          when v_plan = 'pro' and r.above > v_range then 'beyond_plan'
          when r.peeked then 'peeked_today'
          when v_plan = 'ultimate' then case when v_answered then 'peekable' else 'needs_answer' end
          when v_peeks_left <= 0 then case when v_plan = 'member' then 'needs_plan' else 'out_of_peeks' end
          when not v_answered then 'needs_answer'
          else 'peekable'
        end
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
