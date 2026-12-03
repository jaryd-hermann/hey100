-- htg.chat: tomorrow's queue never starts empty (D47). At rollover the best
-- runner-up from today's vote is copied into tomorrow's queue with fresh votes;
-- with no runner-up, a bank question goes in as htg.chat. The AI agent still
-- adds its 3 at 17:00 local, since carried rows don't count as its own.

alter table public.question_candidates
  add column if not exists carry_over boolean not null default false,
  add column if not exists carried_from uuid references public.question_candidates (id) on delete set null;

-- A carried member question doesn't use up its author's one ask for that day.
drop index if exists public.question_candidates_one_per_member_key;
create unique index question_candidates_one_per_member_key
  on public.question_candidates (group_id, for_date, author_user_id)
  where source = 'member' and not carry_over;

create or replace function app.carry_over_question(p_group uuid, p_from date)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g public.groups;
  v_to date := p_from + 1;
  c public.question_candidates;
  pick public.question_bank;
  id_ uuid;
begin
  select * into g from public.groups where id = p_group and status = 'active';
  if g.id is null then
    return null;
  end if;
  if exists (
    select 1 from public.question_candidates
    where group_id = p_group and for_date = v_to and carry_over
  ) then
    return null;
  end if;

  select x.* into c
  from public.question_candidates x
  left join lateral (select count(*) as n from public.question_votes v where v.candidate_id = x.id) v on true
  left join public.profiles a on a.id = x.author_user_id
  where x.group_id = p_group
    and x.for_date = p_from
    and x.status in ('open', 'expired')
    and x.hidden_at is null
    and a.banned_at is null
    and not exists (
      select 1 from public.daily_questions d where d.group_id = p_group and d.text = x.text and d.question_date > p_from - 90
    )
  order by x.pinned desc, v.n desc, (x.source = 'member') desc, (x.source = 'admin') desc,
           x.ai_rank nulls last, x.created_at
  limit 1;

  if c.id is not null then
    insert into public.question_candidates
      (group_id, for_date, text, theme, source, author_user_id, ai_rationale, ai_rank, carry_over, carried_from)
    values
      (p_group, v_to, c.text, c.theme, c.source, c.author_user_id, c.ai_rationale, c.ai_rank, true, c.id)
    returning id into id_;
    return id_;
  end if;

  select qb.* into pick
  from public.question_bank qb
  where qb.active
    and (qb.categories is null or g.category is null or g.category = any (qb.categories))
    and (qb.min_band is null or app.band_rank(g.band_id) >= app.band_rank(qb.min_band))
    and (qb.max_band is null or app.band_rank(g.band_id) <= app.band_rank(qb.max_band))
    and not exists (
      select 1 from public.daily_questions x
      where x.group_id = p_group and x.text = qb.text and x.question_date > p_from - 90
    )
    and not exists (
      select 1 from public.question_candidates x
      where x.group_id = p_group and x.for_date = v_to and x.text = qb.text
    )
  order by qb.used_count, random()
  limit 1;

  if pick.id is null then
    return null;
  end if;
  insert into public.question_candidates (group_id, for_date, text, theme, source, carry_over)
  values (p_group, v_to, pick.text, pick.theme, 'admin', true)
  returning id into id_;
  return id_;
end;
$$;

-- Same as before (plan §6.3), plus the carry-over before the queue expires.
create or replace function app.ensure_today_question(p_group uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  g public.groups;
  d date;
  q uuid;
  win public.question_candidates;
  pick public.question_bank;
begin
  select * into g from public.groups where id = p_group and status = 'active';
  if not found then
    return null;
  end if;
  d := app.group_today(p_group);

  select id into q from public.daily_questions where group_id = p_group and question_date = d;
  if q is not null then
    return q;
  end if;

  perform pg_advisory_xact_lock(hashtext('rollover:' || p_group::text));
  select id into q from public.daily_questions where group_id = p_group and question_date = d;
  if q is not null then
    return q;
  end if;

  select c.* into win
  from public.question_candidates c
  left join lateral (select count(*) as n from public.question_votes v where v.candidate_id = c.id) v on true
  left join public.profiles a on a.id = c.author_user_id
  where c.group_id = p_group
    and c.for_date = d
    and c.status = 'open'
    and c.hidden_at is null
    and a.banned_at is null
    and (c.pinned or v.n > 0 or c.source in ('ai', 'admin'))
  order by c.pinned desc, v.n desc, (c.source = 'member') desc, (c.source = 'admin') desc,
           c.ai_rank nulls last, c.created_at
  limit 1;

  if win.id is not null then
    insert into public.daily_questions (group_id, question_date, text, theme, source, candidate_id, asked_by_user_id)
    values (
      p_group, d, win.text, win.theme, win.source, win.id,
      case when win.source = 'member' then win.author_user_id end
    )
    on conflict (group_id, question_date) do nothing
    returning id into q;

    if q is not null then
      update public.question_candidates set status = 'picked' where id = win.id;
      if win.source = 'member' then
        perform app.enqueue_push(
          win.author_user_id, 'question_picked', 'picked:' || win.id,
          'Your question was picked', win.text, '/group/' || p_group
        );
      end if;
    end if;
  else
    select qb.* into pick
    from public.question_bank qb
    where qb.active
      and (qb.categories is null or g.category is null or g.category = any (qb.categories))
      and (qb.min_band is null or app.band_rank(g.band_id) >= app.band_rank(qb.min_band))
      and (qb.max_band is null or app.band_rank(g.band_id) <= app.band_rank(qb.max_band))
      and not exists (
        select 1 from public.daily_questions x
        where x.group_id = p_group and x.text = qb.text and x.question_date > d - 90
      )
    order by qb.used_count, random()
    limit 1;

    insert into public.daily_questions (group_id, question_date, text, theme, source)
    values (
      p_group, d,
      coalesce(pick.text, 'What was the best decision you made for your business this week?'),
      coalesce(pick.theme, 'product'),
      'bank'
    )
    on conflict (group_id, question_date) do nothing
    returning id into q;

    if q is not null and pick.id is not null then
      update public.question_bank set used_count = used_count + 1 where id = pick.id;
    end if;
  end if;

  perform app.carry_over_question(p_group, d);

  update public.question_candidates
  set status = 'expired'
  where group_id = p_group and for_date <= d and status = 'open';

  if q is null then
    select id into q from public.daily_questions where group_id = p_group and question_date = d;
  end if;
  return q;
end;
$$;

-- Carried rows aren't the agent's: it still fills the group at 17:00 local.
create or replace function public.admin_agent_groups()
returns setof uuid
language sql
stable
security definer
set search_path = public, app
as $$
  select g.id
  from public.groups g
  where g.status = 'active'
    and exists (select 1 from public.memberships m where m.group_id = g.id and m.left_at is null)
    and not exists (
      select 1 from public.question_candidates c
      where c.group_id = g.id and c.for_date = app.queue_date(g.id) and c.source = 'ai' and not c.carry_over
    );
$$;

revoke all on function app.carry_over_question(uuid, date) from public, anon, authenticated;
revoke all on function public.admin_agent_groups() from public, anon, authenticated;
grant execute on function public.admin_agent_groups() to service_role;

-- Today's groups already rolled over: fill tomorrow's queue now.
select app.carry_over_question(g.id, app.group_today(g.id))
from public.groups g
where g.status = 'active';
