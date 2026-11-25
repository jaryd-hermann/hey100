-- htg.chat Phase 4: moderation + admin RPCs for the website (D21, plan §11.1).
-- Every function checks app.is_admin(auth.uid()) and logs to moderation_actions.

-- Banned senders can't DM either (the recipient check was already there).
create or replace function app.can_dm(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select p_from is not null
    and p_to is not null
    and p_from <> p_to
    and not app.is_blocked_pair(p_from, p_to)
    and not exists (select 1 from public.profiles where id in (p_from, p_to) and banned_at is not null)
    and (
      exists (select 1 from public.profiles where id in (p_from, p_to) and is_official)
      or app.shares_group(p_from, p_to)
      or app.dm_thread_between(p_from, p_to) is not null
    );
$$;

create or replace function app.log_moderation(p_action text, p_type text, p_id uuid, p_report uuid, p_note text)
returns void
language sql
security definer
set search_path = public, app
as $$
  insert into public.moderation_actions (admin_id, action, target_type, target_id, report_id, note)
  values (auth.uid(), p_action, p_type, p_id, p_report, nullif(btrim(coalesce(p_note, '')), ''));
$$;

/* ---------------------------------------------------------------- */
/* Previews                                                         */
/* ---------------------------------------------------------------- */

create or replace function app.admin_person(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'id', p.id,
    'name', nullif(p.name, ''),
    'email', u.email,
    'band_id', app.user_band(p.id),
    'plan', p.plan,
    'banned_at', p.banned_at,
    'is_official', p.is_official,
    'open_reports', (select count(*) from public.reports r where r.subject_user_id = p.id and r.status = 'open' and r.target_type <> 'block'),
    'blocked_by', (select count(*) from public.user_blocks b where b.blocked_id = p.id)
  )
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = p_user;
$$;

create or replace function app.report_target(p_type text, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select case p_type
    when 'message' then (
      select jsonb_build_object(
        'body', m.body, 'kind', m.kind, 'created_at', m.created_at,
        'hidden', m.hidden_at is not null, 'deleted', m.deleted_at is not null,
        'group_id', m.group_id, 'group_label', app.group_label(m.group_id),
        'media', (select coalesce(jsonb_agg(mm.path order by mm.sort), '[]'::jsonb) from public.message_media mm where mm.message_id = m.id)
      )
      from public.messages m where m.id = p_id
    )
    when 'dm_message' then (
      select jsonb_build_object(
        'body', m.body, 'created_at', m.created_at, 'thread_id', m.thread_id,
        'hidden', m.hidden_at is not null, 'deleted', m.deleted_at is not null
      )
      from public.dm_messages m where m.id = p_id
    )
    when 'question' then (
      select jsonb_build_object(
        'body', c.text, 'created_at', c.created_at, 'status', c.status,
        'hidden', c.hidden_at is not null, 'group_id', c.group_id, 'group_label', app.group_label(c.group_id)
      )
      from public.question_candidates c where c.id = p_id
    )
    when 'group' then (
      select jsonb_build_object('group_id', g.id, 'group_label', app.group_label(g.id), 'status', g.status)
      from public.groups g where g.id = p_id
    )
    else null
  end;
$$;

/* ---------------------------------------------------------------- */
/* Primitive actions                                                */
/* ---------------------------------------------------------------- */

create or replace function public.admin_set_hidden(p_type text, p_id uuid, p_hidden boolean, p_note text default null, p_report uuid default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  perform app.assert_admin();
  case p_type
    when 'message' then
      update public.messages
      set hidden_at = case when p_hidden then now() end, hidden_by = case when p_hidden then me end
      where id = p_id;
    when 'dm_message' then
      update public.dm_messages set hidden_at = case when p_hidden then now() end where id = p_id;
    when 'question' then
      update public.question_candidates set hidden_at = case when p_hidden then now() end where id = p_id;
    else
      raise exception 'bad_target' using errcode = 'P0001';
  end case;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  perform app.log_moderation(
    case when p_hidden then (case when p_type = 'question' then 'hide_question' else 'hide_message' end) else 'unhide_message' end,
    p_type, p_id, p_report, p_note
  );
end;
$$;

create or replace function public.admin_ban_user(p_user uuid, p_note text default null, p_report uuid default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  if p_user = auth.uid() or exists (select 1 from public.profiles where id = p_user and is_official) then
    raise exception 'cannot_ban' using errcode = 'P0001';
  end if;
  update public.profiles set banned_at = coalesce(banned_at, now()) where id = p_user;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.reports
  set status = 'actioned', action = 'ban', resolved_by = auth.uid(), resolved_at = now()
  where subject_user_id = p_user and status = 'open';
  perform app.log_moderation('ban', 'user', p_user, p_report, p_note);
end;
$$;

create or replace function public.admin_unban_user(p_user uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  update public.profiles set banned_at = null where id = p_user and banned_at is not null;
  if not found then
    raise exception 'not_banned' using errcode = 'P0001';
  end if;
  perform app.log_moderation('unban', 'user', p_user, null, p_note);
end;
$$;

-- Removed members can't rejoin (enter_group raises 'removed').
create or replace function public.admin_remove_from_group(p_user uuid, p_group uuid, p_note text default null, p_report uuid default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  update public.memberships
  set left_at = now(), left_reason = 'removed'
  where user_id = p_user and group_id = p_group and left_at is null;
  if not found then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  perform app.log_moderation('remove_from_group', 'group', p_group, p_report, coalesce(p_note, '') || ' user=' || p_user);
end;
$$;

-- Asks the founder to reconnect: access continues through the grace window.
create or replace function public.admin_reverify_revenue(p_user uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  update public.revenue_connections
  set status = 'disconnected',
      grace_until = now() + make_interval(days => app.setting_int('disconnect_grace_days')),
      error = 'admin_reverify'
  where user_id = p_user and status = 'verified';
  if not found then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;
  perform app.enqueue_push(
    p_user, 'account', 'reverify:' || p_user,
    'Please reconnect your revenue',
    'We need to re-check your revenue. Reconnect within ' || app.setting_int('disconnect_grace_days') || ' days to keep your group.',
    '/settings'
  );
  perform app.log_moderation('reverify_revenue', 'user', p_user, null, p_note);
end;
$$;

/* ---------------------------------------------------------------- */
/* Reports queue                                                    */
/* ---------------------------------------------------------------- */

create or replace function public.admin_reports(p_status text default 'open', p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return coalesce((
    select jsonb_agg(row order by (row ->> 'created_at') desc)
    from (
      select jsonb_build_object(
        'id', r.id,
        'created_at', r.created_at,
        'status', r.status,
        'action', r.action,
        'reason', r.reason,
        'note', r.note,
        'target_type', r.target_type,
        'target_id', r.target_id,
        'target', app.report_target(r.target_type, r.target_id),
        'reporter', app.admin_person(r.reporter_id),
        'subject', app.admin_person(r.subject_user_id),
        'resolved_at', r.resolved_at,
        'same_target', (select count(*) from public.reports x where x.target_type = r.target_type and x.target_id = r.target_id)
      ) as row
      from public.reports r
      where r.target_type <> 'block'
        and (p_status = 'all' or r.status = p_status)
      order by r.created_at desc
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
    ) rows
  ), '[]'::jsonb);
end;
$$;

-- p_action: hide | remove_from_group | ban | dismiss. Resolves every open
-- report on the same target with the same outcome.
create or replace function public.admin_resolve_report(p_report uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r public.reports;
  v_group uuid;
begin
  perform app.assert_admin();
  select * into r from public.reports where id = p_report;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  case p_action
    when 'hide' then
      perform public.admin_set_hidden(r.target_type, r.target_id, true, p_note, r.id);
    when 'remove_from_group' then
      v_group := coalesce(
        (app.report_target(r.target_type, r.target_id) ->> 'group_id')::uuid,
        app.primary_group(r.subject_user_id)
      );
      if r.subject_user_id is null or v_group is null then
        raise exception 'no_group' using errcode = 'P0001';
      end if;
      perform public.admin_remove_from_group(r.subject_user_id, v_group, p_note, r.id);
      if r.target_type in ('message', 'question') then
        perform public.admin_set_hidden(r.target_type, r.target_id, true, p_note, r.id);
      end if;
    when 'ban' then
      if r.subject_user_id is null then
        raise exception 'no_subject' using errcode = 'P0001';
      end if;
      perform public.admin_ban_user(r.subject_user_id, p_note, r.id);
      if r.target_type in ('message', 'dm_message', 'question') then
        perform public.admin_set_hidden(r.target_type, r.target_id, true, p_note, r.id);
      end if;
    when 'dismiss' then
      perform app.log_moderation('dismiss', r.target_type, r.target_id, r.id, p_note);
    else
      raise exception 'bad_action' using errcode = 'P0001';
  end case;

  update public.reports
  set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
      action = p_action,
      resolved_by = auth.uid(),
      resolved_at = now()
  where (id = r.id or (target_type = r.target_type and target_id = r.target_id))
    and status = 'open';
end;
$$;

/* ---------------------------------------------------------------- */
/* Block signals, users, groups, log                                */
/* ---------------------------------------------------------------- */

-- People blocked by others, most-blocked first. A pattern here is a signal to
-- look closer even with no formal report.
create or replace function public.admin_block_signals(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return coalesce((
    select jsonb_agg(row order by (row ->> 'blocked_by')::integer desc, row ->> 'last_at' desc)
    from (
      select jsonb_build_object(
        'person', app.admin_person(b.blocked_id),
        'blocked_by', count(*),
        'last_at', max(b.created_at),
        'blocked_last_7d', count(*) filter (where b.created_at > now() - interval '7 days'),
        'blockers', jsonb_agg(jsonb_build_object('id', bp.id, 'name', nullif(bp.name, ''), 'at', b.created_at) order by b.created_at desc)
      ) as row
      from public.user_blocks b
      join public.profiles bp on bp.id = b.blocker_id
      group by b.blocked_id
      order by count(*) desc, max(b.created_at) desc
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
    ) rows
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_users(p_query text default null, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  q text := nullif(btrim(coalesce(p_query, '')), '');
begin
  perform app.assert_admin();
  return coalesce((
    select jsonb_agg(row order by row ->> 'created_at' desc)
    from (
      select app.admin_person(p.id) || jsonb_build_object(
        'created_at', p.created_at,
        'onboarded_at', p.onboarded_at,
        'last_active_at', p.last_active_at,
        'product', (select jsonb_build_object('name', pr.name, 'category', pr.category, 'url', pr.url) from public.products pr where pr.user_id = p.id),
        'revenue', (
          select jsonb_build_object('provider', rc.provider, 'status', rc.status, 'band_id', rc.band_id,
                                    'mrr_cents', rc.mrr_cents, 'verified_at', rc.verified_at, 'grace_until', rc.grace_until, 'error', rc.error)
          from public.revenue_connections rc where rc.user_id = p.id
        ),
        'groups', (
          select coalesce(jsonb_agg(jsonb_build_object(
            'group_id', m.group_id, 'label', app.group_label(m.group_id), 'is_primary', m.is_primary,
            'left_at', m.left_at, 'left_reason', m.left_reason
          ) order by m.is_primary desc, m.joined_at), '[]'::jsonb)
          from public.memberships m where m.user_id = p.id
        )
      ) as row
      from public.profiles p
      left join auth.users u on u.id = p.id
      where q is null
         or p.name ilike '%' || q || '%'
         or u.email ilike '%' || q || '%'
         or p.id::text = q
         or exists (select 1 from public.products pr where pr.user_id = p.id and pr.name ilike '%' || q || '%')
      order by p.created_at desc
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
    ) rows
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_groups()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return jsonb_build_object(
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'label', app.group_label(g.id),
        'band_id', g.band_id,
        'kind', g.kind,
        'category', g.category,
        'cohort', g.cohort,
        'status', g.status,
        'timezone', g.timezone,
        'created_at', g.created_at,
        'member_count', (select count(*) from public.memberships m where m.group_id = g.id and m.left_at is null),
        'answers_7d', (select count(*) from public.messages x where x.group_id = g.id and x.kind = 'answer' and x.created_at > now() - interval '7 days'),
        'today', (select dq.text from public.daily_questions dq where dq.group_id = g.id and dq.question_date = app.group_today(g.id)),
        'category_mix', (
          select coalesce(jsonb_object_agg(cat, n), '{}'::jsonb)
          from (
            select pr.category as cat, count(*) as n
            from public.memberships m join public.products pr on pr.user_id = m.user_id
            where m.group_id = g.id and m.left_at is null and m.is_primary
            group by pr.category
          ) mix
        )
      ) order by app.band_rank(g.band_id), g.kind, g.category, g.cohort)
      from public.groups g
    ), '[]'::jsonb),
    'proposals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', sp.id, 'band_id', sp.band_id, 'source_group_id', sp.source_group_id,
        'source_label', app.group_label(sp.source_group_id), 'plan', sp.plan,
        'status', sp.status, 'created_at', sp.created_at
      ) order by sp.created_at desc)
      from public.group_split_proposals sp
      where sp.status = 'proposed'
    ), '[]'::jsonb),
    'settings', (
      select jsonb_object_agg(key, value) from app.settings
      where key in ('split_min_members', 'category_min_members', 'cohort_max_members', 'auto_apply_splits')
    )
  );
end;
$$;

create or replace function public.admin_dismiss_split(p_proposal uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  update public.group_split_proposals set status = 'dismissed', resolved_at = now()
  where id = p_proposal and status = 'proposed';
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.admin_moderation_log(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  perform app.assert_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'created_at', a.created_at, 'action', a.action,
      'target_type', a.target_type, 'target_id', a.target_id, 'report_id', a.report_id, 'note', a.note,
      'admin_name', (select nullif(name, '') from public.profiles where id = a.admin_id),
      'subject', case when a.target_type = 'user' then app.admin_person(a.target_id) end
    ) order by a.created_at desc)
    from (select * from public.moderation_actions order by created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 500)) a
  ), '[]'::jsonb);
end;
$$;

-- Counts for the admin home and the hourly report email.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  if not (app.is_admin(auth.uid()) or auth.role() = 'service_role') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open_reports', (select count(*) from public.reports where status = 'open' and target_type <> 'block'),
    'oldest_open_report_at', (select min(created_at) from public.reports where status = 'open' and target_type <> 'block'),
    'reports_last_hour', (select count(*) from public.reports where target_type <> 'block' and created_at > now() - interval '1 hour'),
    'blocks_7d', (select count(*) from public.user_blocks where created_at > now() - interval '7 days'),
    'users', (select count(*) from public.profiles),
    'onboarded', (select count(*) from public.profiles where onboarded_at is not null),
    'paying', (select count(*) from public.profiles where app.user_plan(id) <> 'none'),
    'banned', (select count(*) from public.profiles where banned_at is not null),
    'groups', (select count(*) from public.groups where status = 'active'),
    'answers_today', (select count(*) from public.messages where kind = 'answer' and created_at > now() - interval '24 hours'),
    'open_proposals', (select count(*) from public.group_split_proposals where status = 'proposed'),
    'unread_official', (
      select count(*) from public.dm_messages dm
      join public.dm_threads t on t.id = dm.thread_id and t.is_official
      join public.dm_participants pp on pp.thread_id = t.id and pp.user_id = app.official_user_id()
      where dm.sender_id is distinct from app.official_user_id()
        and (pp.last_read_at is null or dm.created_at > pp.last_read_at)
    )
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* Grants                                                           */
/* ---------------------------------------------------------------- */

revoke all on function
  app.log_moderation(text, text, uuid, uuid, text), app.admin_person(uuid), app.report_target(text, uuid)
from public;

revoke all on function
  public.admin_set_hidden(text, uuid, boolean, text, uuid), public.admin_ban_user(uuid, text, uuid),
  public.admin_unban_user(uuid, text), public.admin_remove_from_group(uuid, uuid, text, uuid),
  public.admin_reverify_revenue(uuid, text), public.admin_reports(text, integer),
  public.admin_resolve_report(uuid, text, text), public.admin_block_signals(integer),
  public.admin_users(text, integer), public.admin_groups(), public.admin_dismiss_split(uuid),
  public.admin_moderation_log(integer), public.admin_overview()
from public, anon;

grant execute on function
  public.admin_set_hidden(text, uuid, boolean, text, uuid), public.admin_ban_user(uuid, text, uuid),
  public.admin_unban_user(uuid, text), public.admin_remove_from_group(uuid, uuid, text, uuid),
  public.admin_reverify_revenue(uuid, text), public.admin_reports(text, integer),
  public.admin_resolve_report(uuid, text, text), public.admin_block_signals(integer),
  public.admin_users(text, integer), public.admin_groups(), public.admin_dismiss_split(uuid),
  public.admin_moderation_log(integer), public.admin_overview()
to authenticated;

grant execute on function public.admin_overview() to service_role;
