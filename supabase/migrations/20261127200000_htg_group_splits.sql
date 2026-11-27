-- Plan §6.6 / D8: a band-wide group with ≥ split_min_members primary members splits by
-- category. Categories with ≥ category_min_members get their own group; everyone else stays
-- in the original, which becomes the band's Mixed group. Proposals wait for an admin unless
-- auto_apply_splits is on. Cohorts already open on overflow in app.pick_group.

create or replace function app.apply_split(p_proposal uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  sp public.group_split_proposals;
  g public.groups;
  c jsonb;
  v_cat text;
  v_new uuid;
  v_today date;
  v_parent_day public.daily_questions;
  v_new_day uuid;
  v_moved integer := 0;
  v_groups jsonb := '[]'::jsonb;
  u record;
begin
  select * into sp from public.group_split_proposals where id = p_proposal and status = 'proposed' for update;
  if sp.id is null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into g from public.groups where id = sp.source_group_id for update;
  if g.id is null or g.status <> 'active' or g.kind <> 'band_all' then
    update public.group_split_proposals set status = 'dismissed', resolved_at = now() where id = sp.id;
    raise exception 'stale_proposal' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('place_me:' || g.band_id));

  v_today := app.group_today(g.id);
  select * into v_parent_day from public.daily_questions where group_id = g.id and question_date = v_today;

  for c in select * from jsonb_array_elements(coalesce(sp.plan -> 'categories', '[]'::jsonb)) loop
    v_cat := c ->> 'category';
    continue when not exists (select 1 from public.categories where slug = v_cat);

    insert into public.groups (band_id, category, kind, cohort, timezone, parent_group_id)
    select g.band_id, v_cat, 'category', coalesce(max(x.cohort), 0) + 1, g.timezone, g.id
    from public.groups x
    where x.band_id = g.band_id and x.kind = 'category' and x.category = v_cat and x.status = 'active'
    returning id into v_new;

    -- Today's question comes along so nobody loses an in-progress day.
    v_new_day := null;
    if v_parent_day.id is not null then
      insert into public.daily_questions (group_id, question_date, text, theme, source, candidate_id, asked_by_user_id, published_at)
      values (v_new, v_today, v_parent_day.text, v_parent_day.theme, v_parent_day.source, v_parent_day.candidate_id, v_parent_day.asked_by_user_id, v_parent_day.published_at)
      returning id into v_new_day;
    end if;

    for u in
      select m.user_id
      from public.memberships m
      join public.products pr on pr.user_id = m.user_id
      where m.group_id = g.id and m.is_primary and m.left_at is null and pr.category = v_cat
    loop
      update public.memberships
      set is_primary = false, left_at = now(), left_reason = 'split'
      where user_id = u.user_id and group_id = g.id;
      insert into public.memberships (user_id, group_id, is_primary)
      values (u.user_id, v_new, true)
      on conflict (user_id, group_id) do update set is_primary = true, left_at = null, left_reason = null, joined_at = now();
      update public.profiles set primary_category = v_cat where id = u.user_id;

      -- Their answer today carries over (text only), so the new room is open to them.
      if v_new_day is not null then
        insert into public.messages (group_id, author_id, day_question_id, kind, body, answered_late, created_at, edited_at)
        select v_new, a.author_id, v_new_day, 'answer', a.body, a.answered_late, a.created_at, a.edited_at
        from public.messages a
        where a.day_question_id = v_parent_day.id and a.author_id = u.user_id and a.kind = 'answer'
          and a.deleted_at is null and a.hidden_at is null;
      end if;

      perform app.enqueue_push(
        u.user_id, 'group_split', 'split:' || v_new,
        'Your group split by category',
        'You''re now in ' || app.group_label(v_new) || '. Earlier days stay readable.',
        '/group/' || v_new
      );
      v_moved := v_moved + 1;
    end loop;

    v_groups := v_groups || jsonb_build_array(jsonb_build_object('group_id', v_new, 'label', app.group_label(v_new)));
  end loop;

  update public.groups
  set kind = 'mixed',
      cohort = (select coalesce(max(x.cohort), 0) + 1 from public.groups x where x.band_id = g.band_id and x.kind = 'mixed' and x.status = 'active'),
      split_at = now()
  where id = g.id;

  update public.group_split_proposals set status = 'applied', resolved_at = now() where id = sp.id;
  return jsonb_build_object('moved', v_moved, 'groups', v_groups, 'mixed', app.group_label(g.id));
end;
$$;

-- Writes a proposal for each band-wide group that has grown enough (one open proposal per group).
create or replace function app.split_groups()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_min integer := coalesce(app.setting_int('split_min_members'), 30);
  v_cat_min integer := coalesce(app.setting_int('category_min_members'), 8);
  v_auto boolean := coalesce(app.setting_text('auto_apply_splits'), 'false') = 'true';
  g record;
  v_plan jsonb;
  v_id uuid;
  v_count integer := 0;
begin
  for g in
    select gr.id, gr.band_id,
      (select count(*) from public.memberships m where m.group_id = gr.id and m.is_primary and m.left_at is null) as members
    from public.groups gr
    where gr.status = 'active' and gr.kind = 'band_all'
      and not exists (select 1 from public.group_split_proposals sp where sp.source_group_id = gr.id and sp.status = 'proposed')
  loop
    continue when g.members < v_min;

    select jsonb_build_object(
      'members', g.members,
      'categories', coalesce(jsonb_agg(jsonb_build_object('category', mix.category, 'members', mix.n) order by mix.n desc) filter (where mix.n >= v_cat_min), '[]'::jsonb),
      'mixed_members', coalesce(sum(mix.n) filter (where mix.n < v_cat_min), 0)
    )
    into v_plan
    from (
      select pr.category, count(*) as n
      from public.memberships m
      join public.products pr on pr.user_id = m.user_id
      where m.group_id = g.id and m.is_primary and m.left_at is null
      group by pr.category
    ) mix;

    continue when jsonb_array_length(v_plan -> 'categories') = 0;

    insert into public.group_split_proposals (band_id, source_group_id, plan)
    values (g.band_id, g.id, v_plan)
    returning id into v_id;
    v_count := v_count + 1;

    if v_auto then
      perform app.apply_split(v_id);
    end if;
  end loop;
  return v_count;
end;
$$;

create or replace function public.admin_apply_split(p_proposal uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return app.apply_split(p_proposal);
end;
$$;

-- Admin button and the daily cron (service role).
create or replace function public.admin_run_splits()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform app.assert_admin();
  end if;
  return app.split_groups();
end;
$$;

revoke all on function app.apply_split(uuid), app.split_groups() from public, anon, authenticated;
revoke all on function public.admin_apply_split(uuid), public.admin_run_splits() from public, anon;
grant execute on function public.admin_apply_split(uuid), public.admin_run_splits() to authenticated, service_role;
