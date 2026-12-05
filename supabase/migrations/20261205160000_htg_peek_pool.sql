-- htg.chat Peek Pool (D53): founders earn when paying members peek the
-- answers they wrote. Each peeker's latest net subscription charge × the pool
-- share is spread over the group-days they read that month (eavesdroppers 2×);
-- a group's pool splits by units among members who were eligible when the read
-- happened. Months close on the 1st into payable earnings that ride the bounty
-- payout rails. Everything that decides money lives here; app and web only read.
-- `peek_pool_enabled` is the server switch (admins always see it); the PostHog
-- flag `peek_pool` hides the UI.

insert into app.settings (key, value) values
  ('peek_pool_enabled', 'false'),
  ('peek_pool_pct', '30'),
  ('peek_pool_answers_needed', '10'),
  ('peek_pool_eavesdrop_weight', '2'),
  ('peek_pool_charge_window_days', '35')
on conflict (key) do nothing;

alter table public.moderation_actions drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'hide_message', 'unhide_message', 'hide_question', 'remove_from_group', 'ban', 'unban', 'reverify_revenue', 'dismiss',
  'bounty_upsert', 'bounty_approve', 'bounty_flag', 'bounty_void', 'bounty_mark_renewed', 'bounty_payout',
  'peek_pool_boost', 'peek_pool_settings', 'peek_pool_close'
));

/* ---------------------------------------------------------------- */
/* Revenue: what each store charge actually brought in              */
/* ---------------------------------------------------------------- */

alter table app.subscription_events
  add column if not exists price_cents integer,
  add column if not exists net_cents integer,
  add column if not exists period_type text;
create index if not exists subscription_events_net_idx on app.subscription_events (user_id, event_at) where net_cents > 0;

drop function if exists public.admin_record_subscription_event(uuid, text, text, timestamptz);
create or replace function public.admin_record_subscription_event(
  p_user uuid, p_type text, p_product text, p_at timestamptz,
  p_price_cents integer default null, p_net_cents integer default null, p_period_type text default null
)
returns void
language sql
security definer
set search_path = app
as $$
  insert into app.subscription_events (user_id, type, product_id, event_at, price_cents, net_cents, period_type)
  values (p_user, p_type, p_product, coalesce(p_at, now()), p_price_cents, p_net_cents, p_period_type);
$$;
revoke all on function public.admin_record_subscription_event(uuid, text, text, timestamptz, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_record_subscription_event(uuid, text, text, timestamptz, integer, integer, text) to service_role;

/* ---------------------------------------------------------------- */
/* Peeks: past days, eavesdrop weight                               */
/* ---------------------------------------------------------------- */

alter table public.peeks add column if not exists eavesdrop boolean not null default false;
create index if not exists peeks_created_idx on public.peeks (created_at);

create or replace function app.peeks_mark_eavesdrop()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.eavesdrop := exists (select 1 from public.eavesdrops e where e.user_id = new.user_id and e.group_id = new.group_id);
  return new;
end;
$$;
drop trigger if exists peeks_eavesdrop on public.peeks;
create trigger peeks_eavesdrop before insert on public.peeks
  for each row execute function app.peeks_mark_eavesdrop();

-- Pro (and credit) peeks open any day they paid for, not only today; Ultimate reads every day above.
create or replace function app.can_read_day(p_user uuid, p_day uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  d record;
  v_plan text;
  above integer;
begin
  if p_user is null or p_day is null then
    return false;
  end if;

  select dq.id, dq.group_id, dq.question_date into d
  from public.daily_questions dq
  where dq.id = p_day;
  if not found then
    return false;
  end if;

  v_plan := app.user_plan(p_user);
  if v_plan = 'none' or app.user_band(p_user) is null then
    return false;
  end if;

  if app.is_member(p_user, d.group_id) or app.was_moved_from(p_user, d.group_id) then
    return app.has_answered(p_user, d.id);
  end if;

  above := app.bands_above(p_user, d.group_id);
  if above is null or above <= 0 or not app.has_answered_any_today(p_user) then
    return false;
  end if;

  if v_plan = 'ultimate' then
    return true;
  end if;

  return above <= app.setting_int('pro_peek_band_range')
    and app.peeked(p_user, d.group_id, d.question_date);
end;
$$;

-- Today by default; p_date peeks a past day (one peek, like today). Ultimate
-- reads are free and recorded so groups earn on old threads too.
drop function if exists public.start_peek(uuid);
create or replace function public.start_peek(p_group uuid, p_date date default null)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_plan text;
  v_above integer;
  v_today date;
  v_date date;
  v_source text;
  v_peek uuid;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform pg_advisory_xact_lock(hashtext('peek:' || me::text));

  if app.is_member(me, p_group) then
    raise exception 'already_member';
  end if;
  v_above := app.bands_above(me, p_group);
  if v_above is null or v_above <= 0 then
    raise exception 'not_above';
  end if;
  v_plan := app.user_plan(me);
  if v_plan = 'none' or app.user_band(me) is null then
    raise exception 'needs_plan';
  end if;
  if not app.has_answered_any_today(me) then
    raise exception 'needs_answer';
  end if;

  perform app.ensure_today_question(p_group);
  v_today := app.group_today(p_group);
  v_date := coalesce(p_date, v_today);
  if v_date > v_today then
    raise exception 'bad_date' using errcode = '22023';
  end if;
  if v_date <> v_today and not exists (
    select 1 from public.daily_questions where group_id = p_group and question_date = v_date
  ) then
    raise exception 'no_question' using errcode = 'P0002';
  end if;
  if app.peeked(me, p_group, v_date) then
    return jsonb_build_object('source', 'already', 'peeks_left', app.peeks_left(me));
  end if;

  if v_plan = 'ultimate' then
    v_source := 'ultimate';
  elsif v_above > app.setting_int('pro_peek_band_range') then
    raise exception 'beyond_plan';
  elsif v_plan = 'pro' and app.weekly_peeks_used(me) < app.setting_int('pro_peeks_per_week') then
    v_source := 'weekly';
  elsif app.peek_credits(me) > 0 then
    v_source := 'credit';
  else
    raise exception 'no_peeks';
  end if;

  insert into public.peeks (user_id, group_id, question_date, source)
  values (me, p_group, v_date, v_source)
  on conflict (user_id, group_id, question_date) do nothing
  returning id into v_peek;

  if v_peek is not null and v_source = 'credit' then
    insert into public.peek_credit_ledger (user_id, delta, reason, peek_id) values (me, -1, 'spend', v_peek);
  end if;

  return jsonb_build_object('source', v_source, 'peeks_left', app.peeks_left(me));
end;
$$;
revoke execute on function public.start_peek(uuid, date) from public, anon;
grant execute on function public.start_peek(uuid, date) to authenticated;

/* ---------------------------------------------------------------- */
/* DM cards (deep links from Jaryd)                                 */
/* ---------------------------------------------------------------- */

alter table public.dm_media drop constraint if exists dm_media_kind_check;
alter table public.dm_media
  add constraint dm_media_kind_check check (kind in ('image', 'video', 'video_note', 'gif', 'file', 'card'));
alter table public.dm_media drop constraint if exists dm_media_source;
alter table public.dm_media add constraint dm_media_source
  check ((kind in ('gif', 'card')) = (path is null) and (kind not in ('gif', 'card') or url is not null));

/* ---------------------------------------------------------------- */
/* Tables                                                           */
/* ---------------------------------------------------------------- */

-- Eligible stretches per member and group; reads only count inside one.
create table app.peek_pool_eligibility (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  from_at timestamptz not null default now(),
  to_at timestamptz,
  check (to_at is null or to_at >= from_at)
);
create unique index peek_pool_eligibility_open on app.peek_pool_eligibility (user_id, group_id) where to_at is null;
create index peek_pool_eligibility_group on app.peek_pool_eligibility (group_id, user_id);

create table app.peek_pool_welcomes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id, group_id)
);

-- Admin boosts: one group (group_id) or the whole month (null), split by peek weight.
create table public.peek_pool_boosts (
  id uuid primary key default gen_random_uuid(),
  month date not null check (extract(day from month) = 1),
  group_id uuid references public.groups (id) on delete cascade,
  amount_cents integer not null check (amount_cents between 100 and 10000000),
  note text check (char_length(note) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index peek_pool_boosts_month on public.peek_pool_boosts (month, group_id);

create table public.peek_pool_months (
  month date primary key check (extract(day from month) = 1),
  pct integer not null,
  pool_cents bigint not null default 0,
  earned_cents bigint not null default 0,
  closed_at timestamptz not null default now(),
  closed_by uuid references public.profiles (id) on delete set null
);

create table public.peek_pool_group_months (
  month date not null references public.peek_pool_months (month) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  gross_cents bigint not null,
  reads integer not null,
  peekers integer not null,
  eavesdrop_reads integer not null,
  boost_cents bigint not null,
  pool_cents bigint not null,
  units bigint not null,
  eligible_units bigint not null,
  primary key (month, group_id)
);

create table public.peek_pool_answer_months (
  month date not null references public.peek_pool_months (month) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reads integer not null,
  eavesdrops integer not null,
  units bigint not null,
  eligible_units bigint not null,
  amount_cents bigint not null,
  could_cents bigint not null,
  primary key (month, message_id)
);
create index peek_pool_answer_months_user on public.peek_pool_answer_months (user_id, group_id);

create table public.peek_pool_earnings (
  id uuid primary key default gen_random_uuid(),
  month date not null references public.peek_pool_months (month) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  units bigint not null,
  eligible_units bigint not null,
  pool_cents bigint not null,
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'payable' check (status in ('payable', 'paid')),
  payout_id uuid references public.bounty_payouts (id) on delete set null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (month, group_id, user_id)
);
create index peek_pool_earnings_user on public.peek_pool_earnings (user_id, status);

-- [WR1] One recap per group per week; members read them in the chat.
create table public.group_recaps (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  week_start date not null,
  stats jsonb not null,
  created_at timestamptz not null default now(),
  unique (group_id, week_start)
);

alter table app.peek_pool_eligibility enable row level security;
alter table app.peek_pool_welcomes enable row level security;
alter table public.peek_pool_boosts enable row level security;
alter table public.peek_pool_months enable row level security;
alter table public.peek_pool_group_months enable row level security;
alter table public.peek_pool_answer_months enable row level security;
alter table public.peek_pool_earnings enable row level security;
alter table public.group_recaps enable row level security;
revoke all on app.peek_pool_eligibility, app.peek_pool_welcomes from public, anon, authenticated;
revoke all on public.peek_pool_boosts, public.peek_pool_months, public.peek_pool_group_months,
  public.peek_pool_answer_months, public.peek_pool_earnings, public.group_recaps from anon, authenticated;

/* ---------------------------------------------------------------- */
/* Helpers                                                          */
/* ---------------------------------------------------------------- */

create or replace function app.peek_pool_on(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce((select value = 'true'::jsonb from app.settings where key = 'peek_pool_enabled'), false)
    or coalesce(app.is_admin(p_user), false);
$$;

create or replace function app.pp_pct()
returns integer
language sql
stable
security definer
set search_path = app
as $$
  select least(greatest(coalesce(app.setting_int('peek_pool_pct'), 30), 0), 50);
$$;

create or replace function app.pp_month_start(p_month date)
returns timestamptz
language sql
immutable
as $$
  select (date_trunc('month', p_month)::date)::timestamp at time zone 'UTC';
$$;

create or replace function app.pp_this_month()
returns date
language sql
stable
as $$
  select date_trunc('month', now() at time zone 'UTC')::date;
$$;

-- Answers that count toward eligibility in one group.
create or replace function app.pp_answers(p_user uuid, p_group uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct m.day_question_id)::integer
  from public.messages m
  join public.daily_questions dq on dq.id = m.day_question_id and dq.group_id = p_group
  where m.author_id = p_user and m.kind = 'answer' and m.hidden_at is null and m.deleted_at is null;
$$;

create or replace function app.pp_renewed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = app
as $$
  select exists (select 1 from app.subscription_events e where e.user_id = p_user and e.type = 'RENEWAL');
$$;

create or replace function app.pp_eligible_at(p_user uuid, p_group uuid, p_at timestamptz)
returns boolean
language sql
stable
security definer
set search_path = app
as $$
  select exists (
    select 1 from app.peek_pool_eligibility el
    where el.user_id = p_user and el.group_id = p_group and el.from_at <= p_at and (el.to_at is null or el.to_at > p_at)
  );
$$;

-- What one peeker is worth this month: their latest net store charge.
create or replace function app.pp_charge_cents(p_user uuid, p_until timestamptz)
returns integer
language sql
stable
security definer
set search_path = app
as $$
  select coalesce((
    select e.net_cents from app.subscription_events e
    where e.user_id = p_user and e.net_cents > 0 and e.event_at <= p_until
      and e.event_at > p_until - make_interval(days => coalesce(app.setting_int('peek_pool_charge_window_days'), 35))
    order by e.event_at desc limit 1
  ), 0);
$$;

/* ---------------------------------------------------------------- */
/* The math                                                         */
/* ---------------------------------------------------------------- */

-- Every read in the month (up to p_until) with its weight and the share of
-- the peeker's charge it carries (gross, before the pool share).
create or replace function app.pp_reads(p_month date, p_until timestamptz)
returns table (
  read_id uuid, peeker uuid, group_id uuid, question_date date, read_at timestamptz,
  eavesdrop boolean, w integer, value_cents numeric
)
language sql
stable
security definer
set search_path = public, app
as $$
  with b as (
    select app.pp_month_start(p_month) as m0,
           app.pp_month_start((p_month + interval '1 month')::date) as m1
  ),
  r as (
    select pk.id, pk.user_id, pk.group_id, pk.question_date, pk.created_at, pk.eavesdrop,
      case when pk.eavesdrop then greatest(coalesce(app.setting_int('peek_pool_eavesdrop_weight'), 2), 1) else 1 end as w
    from public.peeks pk
    join public.profiles p on p.id = pk.user_id and p.banned_at is null
    cross join b
    where pk.created_at >= b.m0 and pk.created_at < b.m1 and pk.created_at <= p_until
  ),
  pe as (
    select r.user_id, sum(r.w) as tw, app.pp_charge_cents(r.user_id, (select least(m1, p_until) from b)) as charge
    from r group by r.user_id
  )
  select r.id, r.user_id, r.group_id, r.question_date, r.created_at, r.eavesdrop, r.w,
    pe.charge::numeric * r.w / pe.tw
  from r join pe on pe.user_id = r.user_id;
$$;

-- Units per answer: each read of a day is w units for every answer that was
-- up when it was read. eligible_units only where the author was eligible then.
create or replace function app.pp_answer_units(p_month date, p_until timestamptz, p_group uuid default null)
returns table (
  group_id uuid, user_id uuid, message_id uuid, question_date date,
  reads integer, eavesdrops integer, units bigint, eligible_units bigint
)
language sql
stable
security definer
set search_path = public, app
as $$
  select r.group_id, m.author_id, m.id, r.question_date,
    count(*)::integer,
    (count(*) filter (where r.eavesdrop))::integer,
    sum(r.w)::bigint,
    coalesce(sum(r.w) filter (where app.pp_eligible_at(m.author_id, r.group_id, r.read_at)), 0)::bigint
  from app.pp_reads(p_month, p_until) r
  join public.daily_questions dq on dq.group_id = r.group_id and dq.question_date = r.question_date
  join public.messages m on m.day_question_id = dq.id and m.kind = 'answer'
    and m.hidden_at is null and m.deleted_at is null and m.created_at <= r.read_at
  join public.profiles p on p.id = m.author_id and p.banned_at is null
  where p_group is null or r.group_id = p_group
  group by r.group_id, m.author_id, m.id, r.question_date;
$$;

-- One row per group with reads or boosts: gross peek value, the pool, units.
create or replace function app.pp_group_pools(p_month date, p_until timestamptz)
returns table (
  group_id uuid, gross_cents bigint, reads integer, peekers integer, eavesdrop_reads integer,
  weight bigint, boost_cents bigint, pool_cents bigint, units bigint, eligible_units bigint
)
language sql
stable
security definer
set search_path = public, app
as $$
  with r as (select * from app.pp_reads(p_month, p_until)),
  g as (
    select r.group_id as gid, sum(r.value_cents) as gross, count(*) as reads,
      count(distinct r.peeker) as peekers, count(*) filter (where r.eavesdrop) as ev, sum(r.w) as weight
    from r group by r.group_id
  ),
  tot as (select coalesce(sum(weight), 0) as tw from g),
  bo as (
    select b.group_id as gid, sum(b.amount_cents) as amt
    from public.peek_pool_boosts b where b.month = date_trunc('month', p_month)::date
    group by b.group_id
  ),
  glob as (select coalesce((select amt from bo where gid is null), 0) as amt),
  u as (
    select au.group_id as gid, sum(au.units) as units, sum(au.eligible_units) as eu
    from app.pp_answer_units(p_month, p_until) au group by au.group_id
  ),
  ids as (select gid from g union select gid from bo where gid is not null),
  calc as (
    select ids.gid,
      coalesce(g.gross, 0) as gross, coalesce(g.reads, 0) as reads, coalesce(g.peekers, 0) as peekers,
      coalesce(g.ev, 0) as ev, coalesce(g.weight, 0) as weight,
      coalesce(bg.amt, 0) + case when tot.tw > 0 then floor(glob.amt::numeric * coalesce(g.weight, 0) / tot.tw) else 0 end as boost,
      coalesce(u.units, 0) as units, coalesce(u.eu, 0) as eu
    from ids
    left join g on g.gid = ids.gid
    left join bo bg on bg.gid = ids.gid
    left join u on u.gid = ids.gid
    cross join tot cross join glob
  )
  select gid, round(gross)::bigint, reads::integer, peekers::integer, ev::integer, weight::bigint,
    boost::bigint, (floor(gross * app.pp_pct() / 100) + boost)::bigint, units::bigint, eu::bigint
  from calc;
$$;

-- Per answer: money for eligible units, "could have earnt" for the rest, at
-- the group's unit value (pool ÷ eligible units; pool ÷ all units if none).
create or replace function app.pp_answer_amounts(p_month date, p_until timestamptz, p_group uuid default null)
returns table (
  group_id uuid, user_id uuid, message_id uuid, question_date date, reads integer, eavesdrops integer,
  units bigint, eligible_units bigint, amount_cents bigint, could_cents bigint, pool_cents bigint, unit_cents numeric
)
language sql
stable
security definer
set search_path = public, app
as $$
  with gp as (
    select * from app.pp_group_pools(p_month, p_until) x where p_group is null or x.group_id = p_group
  ),
  au as (select * from app.pp_answer_units(p_month, p_until, p_group))
  select au.group_id, au.user_id, au.message_id, au.question_date, au.reads, au.eavesdrops,
    au.units, au.eligible_units,
    case when gp.eligible_units > 0 then floor(gp.pool_cents::numeric * au.eligible_units / gp.eligible_units) else 0 end::bigint,
    case when coalesce(nullif(gp.eligible_units, 0), gp.units) > 0
      then floor(gp.pool_cents::numeric * (au.units - au.eligible_units) / coalesce(nullif(gp.eligible_units, 0), gp.units))
      else 0 end::bigint,
    gp.pool_cents,
    case when coalesce(nullif(gp.eligible_units, 0), gp.units) > 0
      then gp.pool_cents::numeric / coalesce(nullif(gp.eligible_units, 0), gp.units) else 0 end
  from au join gp on gp.group_id = au.group_id;
$$;

create or replace function app.pp_member_shares(p_month date, p_until timestamptz, p_group uuid default null)
returns table (
  group_id uuid, user_id uuid, reads integer, units bigint, eligible_units bigint,
  amount_cents bigint, could_cents bigint, pool_cents bigint
)
language sql
stable
security definer
set search_path = public, app
as $$
  select a.group_id, a.user_id, sum(a.reads)::integer, sum(a.units)::bigint, sum(a.eligible_units)::bigint,
    sum(a.amount_cents)::bigint, sum(a.could_cents)::bigint, max(a.pool_cents)::bigint
  from app.pp_answer_amounts(p_month, p_until, p_group) a
  group by a.group_id, a.user_id;
$$;

/* ---------------------------------------------------------------- */
/* Eligibility + Jaryd's DM                                         */
/* ---------------------------------------------------------------- */

create or replace function app.peek_pool_welcome(p_user uuid, p_group uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_thread uuid;
  official uuid := app.official_user_id();
  v_msg uuid;
  v_at timestamptz := now();
begin
  insert into app.peek_pool_welcomes (user_id, group_id) values (p_user, p_group)
  on conflict do nothing;
  if not found or official is null then
    return;
  end if;
  v_thread := app.ensure_official_thread(p_user);
  if v_thread is null then
    return;
  end if;
  perform app.deliver_welcome(p_user);

  insert into public.dm_messages (thread_id, sender_id, body, created_at)
  values (v_thread, official, 'You just became eligible for Peek Pool, well done!', v_at);

  insert into public.dm_messages (thread_id, sender_id, body, created_at)
  values (v_thread, official,
    'Here''s how it works:' || chr(10) || chr(10)
    || 'When paid founders peek into your group, up to 50% of that goes into your group''s pool.' || chr(10) || chr(10)
    || 'Every peek on your answers is a unit. Eavesdroppers count 2×.' || chr(10) || chr(10)
    || 'The pool splits by units each month and pays out via Stripe.',
    v_at + interval '1 second')
  returning id into v_msg;

  insert into public.dm_media (dm_message_id, kind, mime, url, name)
  values (v_msg, 'card', 'application/vnd.htg.card', '/earn?tab=pool&group=' || p_group, 'Peek Pool');

  update public.dm_threads set last_message_at = v_at + interval '1 second' where id = v_thread;
  update public.dm_participants set hidden = false where thread_id = v_thread and user_id = p_user;
end;
$$;

-- Opens or closes eligible stretches for every group the founder is in:
-- Pro or Ultimate, N answers in that group, one full-price renewal.
create or replace function app.peek_pool_sync(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_user_ok boolean;
  v_need integer := greatest(coalesce(app.setting_int('peek_pool_answers_needed'), 10), 1);
  g record;
begin
  select app.user_plan(p_user) in ('pro', 'ultimate') and p.banned_at is null and app.pp_renewed(p_user)
  into v_user_ok
  from public.profiles p where p.id = p_user;
  if v_user_ok is null then
    return;
  end if;

  for g in
    select m.group_id, m.left_at is null as active from public.memberships m where m.user_id = p_user
  loop
    if v_user_ok and g.active and app.pp_answers(p_user, g.group_id) >= v_need then
      insert into app.peek_pool_eligibility (user_id, group_id) values (p_user, g.group_id)
      on conflict (user_id, group_id) where to_at is null do nothing;
    else
      update app.peek_pool_eligibility set to_at = now()
      where user_id = p_user and group_id = g.group_id and to_at is null;
    end if;
  end loop;

  if app.peek_pool_on(p_user) then
    perform app.peek_pool_welcome(p_user, el.group_id)
    from app.peek_pool_eligibility el
    where el.user_id = p_user and el.to_at is null
      and not exists (select 1 from app.peek_pool_welcomes w where w.user_id = p_user and w.group_id = el.group_id);
  end if;
end;
$$;

create or replace function app.on_peek_pool_signal()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if tg_table_name = 'messages' then
    if new.kind = 'answer' then perform app.peek_pool_sync(new.author_id); end if;
  elsif tg_table_name = 'profiles' then
    perform app.peek_pool_sync(new.id);
  else
    perform app.peek_pool_sync(new.user_id);
  end if;
  return new;
exception when others then
  raise warning 'peek_pool_sync failed: %', sqlerrm;
  return new;
end;
$$;

create trigger messages_peek_pool after insert on public.messages
  for each row execute function app.on_peek_pool_signal();
create trigger profiles_peek_pool after update of plan, banned_at on public.profiles
  for each row when (old.plan is distinct from new.plan or old.banned_at is distinct from new.banned_at)
  execute function app.on_peek_pool_signal();
create trigger subscription_events_peek_pool after insert on app.subscription_events
  for each row execute function app.on_peek_pool_signal();
create trigger memberships_peek_pool after insert or update of left_at on public.memberships
  for each row execute function app.on_peek_pool_signal();

/* ---------------------------------------------------------------- */
/* Monthly close                                                    */
/* ---------------------------------------------------------------- */

create or replace function app.peek_pool_close(p_month date, p_by uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_until timestamptz := app.pp_month_start((v_month + interval '1 month')::date);
  v_pool bigint;
  v_earned bigint;
  v_label text := to_char(v_month, 'FMMonth');
begin
  if v_until > now() then
    raise exception 'month_open' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('peek_pool_close'));
  if exists (select 1 from public.peek_pool_months where month = v_month) then
    return jsonb_build_object('closed', false, 'reason', 'already_closed');
  end if;

  insert into public.peek_pool_months (month, pct, closed_by) values (v_month, app.pp_pct(), p_by);

  insert into public.peek_pool_group_months
    (month, group_id, gross_cents, reads, peekers, eavesdrop_reads, boost_cents, pool_cents, units, eligible_units)
  select v_month, gp.group_id, gp.gross_cents, gp.reads, gp.peekers, gp.eavesdrop_reads, gp.boost_cents,
    gp.pool_cents, gp.units, gp.eligible_units
  from app.pp_group_pools(v_month, v_until) gp;

  insert into public.peek_pool_answer_months
    (month, message_id, group_id, user_id, reads, eavesdrops, units, eligible_units, amount_cents, could_cents)
  select v_month, a.message_id, a.group_id, a.user_id, a.reads, a.eavesdrops, a.units, a.eligible_units,
    a.amount_cents, a.could_cents
  from app.pp_answer_amounts(v_month, v_until) a;

  insert into public.peek_pool_earnings (month, group_id, user_id, units, eligible_units, pool_cents, amount_cents)
  select v_month, am.group_id, am.user_id, sum(am.units), sum(am.eligible_units), max(gm.pool_cents), sum(am.amount_cents)
  from public.peek_pool_answer_months am
  join public.peek_pool_group_months gm on gm.month = am.month and gm.group_id = am.group_id
  join public.profiles p on p.id = am.user_id and p.banned_at is null
  where am.month = v_month
  group by am.group_id, am.user_id
  having sum(am.amount_cents) > 0;

  select coalesce(sum(pool_cents), 0) into v_pool from public.peek_pool_group_months where month = v_month;
  select coalesce(sum(amount_cents), 0) into v_earned from public.peek_pool_earnings where month = v_month;
  update public.peek_pool_months set pool_cents = v_pool, earned_cents = v_earned where month = v_month;

  perform app.enqueue_push(
    e.user_id, 'peek_pool', 'peek_pool:' || v_month || ':' || e.group_id,
    v_label || ' Peek Pool · $' || to_char(e.amount_cents / 100.0, 'FM999990.00'),
    'Your share of ' || app.group_label(e.group_id) || ' is payable. Payouts go out on Mondays.',
    '/earn?tab=payouts'
  )
  from public.peek_pool_earnings e where e.month = v_month;

  return jsonb_build_object('closed', true, 'month', v_month, 'pool_cents', v_pool, 'earned_cents', v_earned);
end;
$$;

-- Cron: on the 1st, close last month (only while the pool is switched on).
create or replace function app.peek_pool_close_due()
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_month date := (app.pp_this_month() - interval '1 month')::date;
begin
  if not coalesce((select value = 'true'::jsonb from app.settings where key = 'peek_pool_enabled'), false) then
    return jsonb_build_object('closed', false, 'reason', 'disabled');
  end if;
  return app.peek_pool_close(v_month, null);
end;
$$;

/* ---------------------------------------------------------------- */
/* Weekly recap                                                     */
/* ---------------------------------------------------------------- */

-- Monday: last week's recap for every open group that had something happen.
create or replace function app.group_recaps_weekly(p_group uuid default null, p_week date default null)
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_week date := coalesce(p_week, (date_trunc('week', now() at time zone 'UTC') - interval '7 days')::date);
  v_from timestamptz := v_week::timestamp at time zone 'UTC';
  v_to timestamptz := (v_week + 7)::timestamp at time zone 'UTC';
  g record;
  v_stats jsonb;
  v_recap uuid;
  n integer := 0;
begin
  for g in
    with pools as (
      select * from app.pp_group_pools(date_trunc('month', v_week)::date, v_to)
    )
    select gr.id,
      coalesce(s.member_count, 0) as members,
      coalesce(s.combined_mrr_cents, 0) as xp,
      (select count(*) from public.memberships m where m.group_id = gr.id and m.left_at is null
         and m.joined_at >= v_from and m.joined_at < v_to)::integer as new_members,
      (select count(*) from public.peeks pk where pk.group_id = gr.id and pk.created_at >= v_from and pk.created_at < v_to)::integer as peeks,
      (select count(*) from public.eavesdrops e where e.group_id = gr.id)::integer as eavesdroppers,
      (select (r.stats ->> 'xp_cents')::bigint from public.group_recaps r where r.group_id = gr.id and r.week_start < v_week
         order by r.week_start desc limit 1) as prev_xp,
      coalesce((select pl.pool_cents from pools pl where pl.group_id = gr.id), 0) as pool
    from public.groups gr
    left join public.group_stats s on s.group_id = gr.id
    where gr.status = 'active' and (p_group is null or gr.id = p_group)
  loop
    if p_group is null and g.new_members = 0 and g.peeks = 0 then
      continue;
    end if;
    v_stats := jsonb_build_object(
      'week_start', v_week,
      'week_end', v_week + 6,
      'new_members', g.new_members,
      'members', g.members,
      'xp_cents', g.xp,
      'xp_change_pct', case when coalesce(g.prev_xp, 0) > 0 then round((g.xp - g.prev_xp) * 100.0 / g.prev_xp, 1) end,
      'peeks', g.peeks,
      'eavesdroppers', g.eavesdroppers,
      'pool_cents', g.pool,
      'pool_month', date_trunc('month', v_week)::date
    );
    insert into public.group_recaps (group_id, week_start, stats) values (g.id, v_week, v_stats)
    on conflict (group_id, week_start) do update set stats = excluded.stats, created_at = now()
    returning id into v_recap;

    perform app.enqueue_push(
      m.user_id, 'group_recap', 'group_recap:' || g.id || ':' || v_week,
      'Your week in ' || app.group_label(g.id),
      case when g.new_members > 0 then '+' || g.new_members || ' new members · ' else '' end
        || g.peeks || ' peeks in'
        || case when g.pool > 0 then ' · $' || (g.pool / 100) || ' pool' else '' end,
      '/group/' || g.id || '/recap/' || v_recap
    )
    from public.memberships m
    join public.profiles p on p.id = m.user_id and p.banned_at is null
    where m.group_id = g.id and m.left_at is null and not coalesce(m.muted, false)
      and app.peek_pool_on(m.user_id);
    n := n + 1;
  end loop;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* App RPCs                                                         */
/* ---------------------------------------------------------------- */

-- [E2][E2a] Peek Pool for one of your groups (primary by default).
create or replace function public.peek_pool_me(p_group uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_group uuid;
  v_month date := app.pp_this_month();
  v_need integer := greatest(coalesce(app.setting_int('peek_pool_answers_needed'), 10), 1);
  gp record;
  sh record;
  prof public.profiles;
  el app.peek_pool_eligibility;
  v_reads integer;
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  v_group := coalesce(p_group, app.primary_group(me));
  if v_group is null then
    return jsonb_build_object('enabled', app.peek_pool_on(me), 'groups', '[]'::jsonb, 'group', null);
  end if;
  if not app.is_member(me, v_group) then
    raise exception 'not_member' using errcode = '42501';
  end if;

  select * into prof from public.profiles where id = me;
  select * into gp from app.pp_group_pools(v_month, now()) x where x.group_id = v_group;
  select * into sh from app.pp_member_shares(v_month, now(), v_group) x where x.user_id = me;
  select * into el from app.peek_pool_eligibility x where x.user_id = me and x.group_id = v_group and x.to_at is null;

  return jsonb_build_object(
    'enabled', app.peek_pool_on(me),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object('group_id', m.group_id, 'label', app.group_label(m.group_id))
        order by m.is_primary desc, m.joined_at)
      from public.memberships m join public.groups g on g.id = m.group_id and g.status = 'active'
      where m.user_id = me and m.left_at is null
    ), '[]'::jsonb),
    'group', jsonb_build_object(
      'group_id', v_group,
      'label', app.group_label(v_group),
      'members', (select coalesce(s.member_count, 0) from public.group_stats s where s.group_id = v_group),
      'xp_cents', (select coalesce(s.combined_mrr_cents, 0) from public.group_stats s where s.group_id = v_group)
    ),
    'month', v_month,
    'pays_out', (v_month + interval '1 month')::date,
    'pct', app.pp_pct(),
    'gross_cents', coalesce(gp.gross_cents, 0),
    'group_cents', coalesce(gp.pool_cents, 0) - coalesce(gp.boost_cents, 0),
    'htg_cents', coalesce(gp.gross_cents, 0) - (coalesce(gp.pool_cents, 0) - coalesce(gp.boost_cents, 0)),
    'boost_cents', coalesce(gp.boost_cents, 0),
    'pool_cents', coalesce(gp.pool_cents, 0),
    'reads', coalesce(gp.reads, 0),
    'peekers', coalesce(gp.peekers, 0),
    'eavesdrop_reads', coalesce(gp.eavesdrop_reads, 0),
    'units', coalesce(gp.units, 0),
    'eligible_units', coalesce(gp.eligible_units, 0),
    'me', jsonb_build_object(
      'eligible', el.id is not null,
      'eligible_since', el.from_at,
      'plan', app.user_plan(me),
      'pro_or_ultimate', app.user_plan(me) in ('pro', 'ultimate'),
      'answers', app.pp_answers(me, v_group),
      'answers_needed', v_need,
      'renewed', app.pp_renewed(me),
      'renews_at', prof.plan_expires_at,
      'reads', coalesce(sh.reads, 0),
      'units', coalesce(sh.units, 0),
      'eligible_units', coalesce(sh.eligible_units, 0),
      'amount_cents', coalesce(sh.amount_cents, 0),
      'could_cents', coalesce(sh.could_cents, 0),
      'share_pct', case when coalesce(gp.eligible_units, 0) > 0
        then round(coalesce(sh.eligible_units, 0) * 100.0 / gp.eligible_units, 1) else 0 end,
      'unit_cents', case when coalesce(nullif(gp.eligible_units, 0), gp.units, 0) > 0
        then round(gp.pool_cents::numeric / coalesce(nullif(gp.eligible_units, 0), gp.units), 2) else 0 end
    ),
    'chart', app.pp_chart(v_group, 14),
    'bands', app.pp_bands(v_group, v_month)
  );
end;
$$;

-- Daily peeks (eavesdrop reads separate) for the last p_days days.
create or replace function app.pp_chart(p_group uuid, p_days integer)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object('date', s.d::date, 'peeks', coalesce(c.peeks, 0), 'eavesdrops', coalesce(c.ev, 0)) order by s.d), '[]'::jsonb)
  from generate_series((now() at time zone 'UTC')::date - (greatest(p_days, 1) - 1), (now() at time zone 'UTC')::date, interval '1 day') s(d)
  left join (
    select (pk.created_at at time zone 'UTC')::date as day,
      count(*) filter (where not pk.eavesdrop) as peeks, count(*) filter (where pk.eavesdrop) as ev
    from public.peeks pk
    where pk.group_id = p_group and pk.created_at >= now() - make_interval(days => greatest(p_days, 1))
    group by 1
  ) c on c.day = s.d::date;
$$;

-- Where this month's peekers come from, by their band (never who).
create or replace function app.pp_bands(p_group uuid, p_month date)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with r as (
    select app.user_band(pk.user_id) as band
    from public.peeks pk
    where pk.group_id = p_group and pk.created_at >= app.pp_month_start(p_month)
  ),
  t as (select count(*) as n from r)
  select coalesce(jsonb_agg(jsonb_build_object('band_id', b.id, 'label', b.label, 'pct', round(x.n * 100.0 / t.n))
    order by x.n desc), '[]'::jsonb)
  from (select band, count(*) as n from r where band is not null group by band) x
  join public.bands b on b.id = x.band
  cross join t
  where t.n > 0;
$$;

-- [E3] Your answers by earnings for a month (live for this month, snapshot after close).
create or replace function public.peek_pool_answers(p_group uuid, p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_month date := date_trunc('month', coalesce(p_month, app.pp_this_month()))::date;
  v_closed boolean;
begin
  if me is null or not app.is_member(me, p_group) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  v_closed := exists (select 1 from public.peek_pool_months where month = v_month);

  return (
    with a as (
      select am.message_id, am.reads, am.eavesdrops, am.units, am.eligible_units, am.amount_cents, am.could_cents
      from public.peek_pool_answer_months am
      where v_closed and am.month = v_month and am.group_id = p_group and am.user_id = me
      union all
      select x.message_id, x.reads, x.eavesdrops, x.units, x.eligible_units, x.amount_cents, x.could_cents
      from app.pp_answer_amounts(v_month, now(), p_group) x
      where not v_closed and x.user_id = me
    )
    select jsonb_build_object(
      'month', v_month,
      'closed', v_closed,
      'amount_cents', coalesce(sum(a.amount_cents), 0),
      'could_cents', coalesce(sum(a.could_cents), 0),
      'units', coalesce(sum(a.units), 0),
      'eligible_units', coalesce(sum(a.eligible_units), 0),
      'answers', coalesce(jsonb_agg(jsonb_build_object(
        'message_id', a.message_id,
        'question', dq.text,
        'date', dq.question_date,
        'body', left(m.body, 160),
        'reads', a.reads,
        'eavesdrops', a.eavesdrops,
        'units', a.units,
        'eligible_units', a.eligible_units,
        'amount_cents', a.amount_cents,
        'could_cents', a.could_cents
      ) order by a.amount_cents desc, a.units desc) filter (where a.message_id is not null), '[]'::jsonb)
    )
    from a
    join public.messages m on m.id = a.message_id
    join public.daily_questions dq on dq.id = m.day_question_id
  );
end;
$$;

-- [E4] Who peeked: by band and time, never who.
create or replace function public.peek_pool_history(p_group uuid, p_days integer default 14, p_mine boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_days integer := least(greatest(coalesce(p_days, 14), 1), 90);
begin
  if me is null or not app.is_member(me, p_group) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'chart', app.pp_chart(p_group, v_days),
    'bands', app.pp_bands(p_group, app.pp_this_month()),
    'items', coalesce((
      select jsonb_agg(it order by (it ->> 'at') desc)
      from (
        select it from (
          select jsonb_build_object(
            'kind', 'peek',
            'at', pk.created_at,
            'band_label', (select b.label from public.bands b where b.id = app.user_band(pk.user_id)),
            'eavesdrop', pk.eavesdrop,
            'question', dq.text,
            'mine', exists (
              select 1 from public.messages m
              where m.day_question_id = dq.id and m.author_id = me and m.kind = 'answer'
                and m.deleted_at is null and m.created_at <= pk.created_at
            )
          ) as it
          from public.peeks pk
          join public.daily_questions dq on dq.group_id = pk.group_id and dq.question_date = pk.question_date
          where pk.group_id = p_group and pk.created_at >= now() - make_interval(days => v_days)
          union all
          select jsonb_build_object(
            'kind', 'eavesdrop',
            'at', e.created_at,
            'band_label', (select b.label from public.bands b where b.id = app.user_band(e.user_id)),
            'eavesdrop', true,
            'question', null,
            'mine', false
          )
          from public.eavesdrops e
          where e.group_id = p_group and e.created_at >= now() - make_interval(days => v_days)
        ) x
        where not coalesce(p_mine, false) or (x.it ->> 'mine')::boolean
        order by (x.it ->> 'at') desc
        limit 60
      ) y
    ), '[]'::jsonb)
  );
end;
$$;

-- [Entry] Chat header chip + banner, and peeks/earnings on your own answers.
create or replace function public.group_pool(p_group uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_month date := app.pp_this_month();
  gp record;
begin
  if me is null or not app.is_member(me, p_group) or not app.peek_pool_on(me) then
    return null;
  end if;
  select * into gp from app.pp_group_pools(v_month, now()) x where x.group_id = p_group;
  return jsonb_build_object(
    'pool_cents', coalesce(gp.pool_cents, 0),
    'peekers', coalesce(gp.peekers, 0),
    'reads', coalesce(gp.reads, 0),
    'answers', coalesce((
      with cur as (select a.message_id, a.amount_cents from app.pp_answer_amounts(v_month, now(), p_group) a where a.user_id = me)
      select jsonb_object_agg(x.message_id::text, jsonb_build_object(
        'reads', x.reads, 'eavesdrops', x.eavesdrops, 'amount_cents', x.amount_cents
      ))
      from (
        select m.id as message_id,
          (select count(*) from public.peeks pk where pk.group_id = p_group and pk.question_date = dq.question_date
             and pk.created_at >= m.created_at)::integer as reads,
          (select count(*) from public.peeks pk where pk.group_id = p_group and pk.question_date = dq.question_date
             and pk.created_at >= m.created_at and pk.eavesdrop)::integer as eavesdrops,
          coalesce((select sum(am.amount_cents) from public.peek_pool_answer_months am where am.message_id = m.id), 0)
            + coalesce((select cur.amount_cents from cur where cur.message_id = m.id), 0)
            as amount_cents
        from public.messages m
        join public.daily_questions dq on dq.id = m.day_question_id and dq.group_id = p_group
        where m.author_id = me and m.kind = 'answer' and m.deleted_at is null
          and dq.question_date >= (now() at time zone 'UTC')::date - 60
      ) x
      where x.reads > 0
    ), '{}'::jsonb)
  );
end;
$$;

-- [WR1] Recaps for the chat, newest first.
create or replace function public.group_recaps(p_group uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'week_start', r.week_start, 'created_at', r.created_at, 'stats', r.stats)
    order by r.week_start desc), '[]'::jsonb)
  from (
    select * from public.group_recaps r
    where r.group_id = p_group and app.is_member(auth.uid(), p_group) and app.peek_pool_on(auth.uid())
    order by r.week_start desc limit 8
  ) r;
$$;

-- [WR2] One recap plus your week: what your answers earned or could have.
create or replace function public.group_recap(p_recap uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  r public.group_recaps;
  v_from timestamptz;
  v_to timestamptz;
  v_unit numeric;
  gp record;
  w record;
begin
  select * into r from public.group_recaps where id = p_recap;
  if r.id is null or me is null or not app.is_member(me, r.group_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  v_from := r.week_start::timestamp at time zone 'UTC';
  v_to := (r.week_start + 7)::timestamp at time zone 'UTC';
  select * into gp from app.pp_group_pools(date_trunc('month', r.week_start)::date,
    least(now(), app.pp_month_start((date_trunc('month', r.week_start) + interval '1 month')::date))) x
  where x.group_id = r.group_id;
  v_unit := case when coalesce(nullif(gp.eligible_units, 0), gp.units, 0) > 0
    then gp.pool_cents::numeric / coalesce(nullif(gp.eligible_units, 0), gp.units) else 0 end;

  select count(distinct m.id)::integer as answers, count(*)::integer as reads,
    coalesce(sum(case when pk.eavesdrop then greatest(coalesce(app.setting_int('peek_pool_eavesdrop_weight'), 2), 1) else 1 end)
      filter (where app.pp_eligible_at(me, r.group_id, pk.created_at)), 0) as eu,
    coalesce(sum(case when pk.eavesdrop then greatest(coalesce(app.setting_int('peek_pool_eavesdrop_weight'), 2), 1) else 1 end)
      filter (where not app.pp_eligible_at(me, r.group_id, pk.created_at)), 0) as iu
  into w
  from public.peeks pk
  join public.daily_questions dq on dq.group_id = pk.group_id and dq.question_date = pk.question_date
  join public.messages m on m.day_question_id = dq.id and m.author_id = me and m.kind = 'answer'
    and m.deleted_at is null and m.created_at <= pk.created_at
  where pk.group_id = r.group_id and pk.created_at >= v_from and pk.created_at < v_to;

  return jsonb_build_object(
    'id', r.id,
    'group_id', r.group_id,
    'label', app.group_label(r.group_id),
    'stats', r.stats,
    'me', jsonb_build_object(
      'plan', app.user_plan(me),
      'eligible', exists (select 1 from app.peek_pool_eligibility el where el.user_id = me and el.group_id = r.group_id and el.to_at is null),
      'answers_peeked', coalesce(w.answers, 0),
      'reads', coalesce(w.reads, 0),
      'earned_cents', floor(coalesce(w.eu, 0) * v_unit)::bigint,
      'could_cents', floor(coalesce(w.iu, 0) * v_unit)::bigint
    )
  );
end;
$$;

/* ---------------------------------------------------------------- */
/* Earnings + payouts (bounties and Peek Pool together)             */
/* ---------------------------------------------------------------- */

create or replace function public.my_earnings()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  with me as (select auth.uid() as id),
  cl as (select c.* from public.bounty_claims c, me where c.inviter_id = me.id),
  pe as (select e.* from public.peek_pool_earnings e, me where e.user_id = me.id),
  live as (
    select coalesce(sum(s.amount_cents), 0) as cents
    from me
    join public.memberships m on m.user_id = me.id and m.left_at is null
    cross join lateral app.pp_member_shares(app.pp_this_month(), now(), m.group_id) s
    where s.user_id = me.id
  )
  select jsonb_build_object(
    'payable_cents', coalesce((select sum(amount_cents) from cl where status = 'payable'), 0)
      + coalesce((select sum(amount_cents) from pe where status = 'payable'), 0),
    'bounty_payable_cents', coalesce((select sum(amount_cents) from cl where status = 'payable'), 0),
    'pool_payable_cents', coalesce((select sum(amount_cents) from pe where status = 'payable'), 0),
    'pending_cents', coalesce((select sum(amount_cents) from cl where status in ('reserved', 'qualified')), 0)
      + (select cents from live),
    'pool_pending_cents', (select cents from live),
    'paid_cents', coalesce((select sum(amount_cents) from cl where status = 'paid'), 0)
      + coalesce((select sum(amount_cents) from pe where status = 'paid'), 0),
    'min_payout_cents', coalesce(app.setting_int('bounty_payout_min_cents'), 2500),
    'next_payout', (date_trunc('week', now()) + interval '7 days')::date,
    'payouts_ready', coalesce((select pa.payouts_enabled from app.payout_accounts pa, me where pa.user_id = me.id), false),
    'history', coalesce((
      select jsonb_agg(h order by (h ->> 'at') desc)
      from (
        select jsonb_build_object(
          'id', c.id,
          'source', 'bounty',
          'name', (select coalesce(nullif(split_part(p.name, ' ', 1), ''), 'A founder') from public.profiles p where p.id = c.invitee_id),
          'label', app.bounty_label(c.bounty_id),
          'status', c.status,
          'amount_cents', c.amount_cents,
          'at', coalesce(c.paid_at, c.voided_at, c.payable_at, c.qualified_at, c.reserved_at),
          'void_reason', c.void_reason
        ) as h
        from cl c
        union all
        select jsonb_build_object(
          'id', e.id,
          'source', 'peek_pool',
          'name', to_char(e.month, 'FMMonth') || ' pool',
          'label', e.eligible_units || ' units · '
            || case when gm.eligible_units > 0 then round(e.eligible_units * 100.0 / gm.eligible_units, 1) else 0 end
            || '% of $' || to_char(e.pool_cents / 100.0, 'FM999,999,990'),
          'group_label', app.group_label(e.group_id),
          'status', e.status,
          'amount_cents', e.amount_cents,
          'at', coalesce(e.paid_at, e.created_at),
          'void_reason', null
        )
        from pe e
        left join public.peek_pool_group_months gm on gm.month = e.month and gm.group_id = e.group_id
      ) x
    ), '[]'::jsonb)
  )
  from me
  where me.id is not null;
$$;

create or replace function public.admin_bounty_payouts_due()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', t.user_id, 'stripe_account_id', pa.stripe_account_id,
    'amount_cents', t.total, 'claim_ids', t.claims, 'earning_ids', t.earnings
  )), '[]'::jsonb)
  from (
    select x.user_id, sum(x.amount)::integer as total,
      coalesce(array_agg(x.id) filter (where x.src = 'claim'), '{}') as claims,
      coalesce(array_agg(x.id) filter (where x.src = 'pool'), '{}') as earnings
    from (
      select inviter_id as user_id, id, amount_cents as amount, 'claim' as src
      from public.bounty_claims where status = 'payable' and not review and payout_id is null
      union all
      select user_id, id, amount_cents, 'pool'
      from public.peek_pool_earnings where status = 'payable' and payout_id is null
    ) x
    group by x.user_id
  ) t
  join app.payout_accounts pa on pa.user_id = t.user_id and pa.payouts_enabled
  where t.total >= coalesce(app.setting_int('bounty_payout_min_cents'), 2500);
$$;

drop function if exists public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text);
create or replace function public.admin_record_bounty_payout(
  p_user uuid, p_claims uuid[], p_amount integer, p_method text, p_transfer text, p_error text,
  p_earnings uuid[] default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v_ok boolean := p_error is null;
begin
  if not (app.is_admin(auth.uid()) or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.bounty_payouts (user_id, amount_cents, status, method, stripe_transfer_id, error, paid_at)
  values (p_user, p_amount, case when v_ok then 'paid' else 'failed' end, coalesce(p_method, 'stripe'), p_transfer, p_error,
          case when v_ok then now() end)
  returning id into v_id;
  if v_ok then
    update public.bounty_claims
    set status = 'paid', paid_at = now(), payout_id = v_id, updated_at = now()
    where id = any (coalesce(p_claims, '{}')) and inviter_id = p_user and status = 'payable';
    update public.peek_pool_earnings
    set status = 'paid', paid_at = now(), payout_id = v_id
    where id = any (coalesce(p_earnings, '{}')) and user_id = p_user and status = 'payable';
    perform app.enqueue_push(
      p_user, 'bounty', 'bounty:payout:' || v_id,
      'Payout sent · $' || (p_amount / 100), 'On its way to your bank. It usually lands in 2–3 days.', '/earn?tab=payouts'
    );
  end if;
  return v_id;
end;
$$;

/* ---------------------------------------------------------------- */
/* Web admin                                                        */
/* ---------------------------------------------------------------- */

create or replace function public.admin_peek_pool(p_month date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_month date := date_trunc('month', coalesce(p_month, app.pp_this_month()))::date;
  v_closed boolean;
begin
  if not app.is_admin(auth.uid()) and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_closed := exists (select 1 from public.peek_pool_months where month = v_month);
  return jsonb_build_object(
    'enabled', coalesce((select value = 'true'::jsonb from app.settings where key = 'peek_pool_enabled'), false),
    'pct', app.pp_pct(),
    'answers_needed', app.setting_int('peek_pool_answers_needed'),
    'month', v_month,
    'closed', v_closed,
    'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month desc) from public.peek_pool_months m), '[]'::jsonb),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'group_id', x.group_id, 'label', app.group_label(x.group_id),
        'gross_cents', x.gross_cents, 'reads', x.reads, 'peekers', x.peekers, 'eavesdrop_reads', x.eavesdrop_reads,
        'boost_cents', x.boost_cents, 'pool_cents', x.pool_cents, 'units', x.units, 'eligible_units', x.eligible_units,
        'eligible_members', (select count(*) from app.peek_pool_eligibility el where el.group_id = x.group_id and el.to_at is null)
      ) order by x.pool_cents desc)
      from (
        select gm.group_id, gm.gross_cents, gm.reads, gm.peekers, gm.eavesdrop_reads, gm.boost_cents, gm.pool_cents, gm.units, gm.eligible_units
        from public.peek_pool_group_months gm where v_closed and gm.month = v_month
        union all
        select gp.group_id, gp.gross_cents, gp.reads, gp.peekers, gp.eavesdrop_reads, gp.boost_cents, gp.pool_cents, gp.units, gp.eligible_units
        from app.pp_group_pools(v_month, least(now(), app.pp_month_start((v_month + interval '1 month')::date))) gp where not v_closed
      ) x
    ), '[]'::jsonb),
    'boosts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'group_id', b.group_id, 'label', case when b.group_id is null then 'Whole month' else app.group_label(b.group_id) end,
        'amount_cents', b.amount_cents, 'note', b.note, 'created_at', b.created_at
      ) order by b.created_at desc)
      from public.peek_pool_boosts b where b.month = v_month
    ), '[]'::jsonb),
    'all_groups', coalesce((
      select jsonb_agg(jsonb_build_object('group_id', g.id, 'label', app.group_label(g.id)) order by app.group_label(g.id))
      from public.groups g where g.status = 'active' and not g.dev_mock
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_peek_pool_boost(p_group uuid, p_month date, p_cents integer, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v_month date := date_trunc('month', coalesce(p_month, app.pp_this_month()))::date;
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.peek_pool_months where month = v_month) then
    raise exception 'month_closed' using errcode = 'P0001';
  end if;
  insert into public.peek_pool_boosts (month, group_id, amount_cents, note, created_by)
  values (v_month, p_group, p_cents, nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  insert into public.moderation_actions (admin_id, action, target_type, target_id, note)
  values (auth.uid(), 'peek_pool_boost', case when p_group is null then 'peek_pool' else 'group' end,
    coalesce(p_group, v_id), '$' || (p_cents / 100) || ' ' || to_char(v_month, 'Mon YYYY'));
  return v_id;
end;
$$;

create or replace function public.admin_peek_pool_settings(p_enabled boolean, p_pct integer, p_answers integer)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_pct is not null and (p_pct < 0 or p_pct > 50) then
    raise exception 'pct_out_of_range' using errcode = '22023';
  end if;
  if p_enabled is not null then
    update app.settings set value = to_jsonb(p_enabled) where key = 'peek_pool_enabled';
  end if;
  if p_pct is not null then
    update app.settings set value = to_jsonb(p_pct) where key = 'peek_pool_pct';
  end if;
  if p_answers is not null and p_answers between 1 and 100 then
    update app.settings set value = to_jsonb(p_answers) where key = 'peek_pool_answers_needed';
  end if;
  insert into public.moderation_actions (admin_id, action, target_type, target_id, note)
  values (auth.uid(), 'peek_pool_settings', 'peek_pool', auth.uid(),
    'enabled=' || coalesce(p_enabled::text, '-') || ' pct=' || coalesce(p_pct::text, '-') || ' answers=' || coalesce(p_answers::text, '-'));
end;
$$;

create or replace function public.admin_peek_pool_close(p_month date)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v jsonb;
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v := app.peek_pool_close(p_month, auth.uid());
  insert into public.moderation_actions (admin_id, action, target_type, target_id, note)
  values (auth.uid(), 'peek_pool_close', 'peek_pool', auth.uid(), to_char(p_month, 'Mon YYYY'));
  return v;
end;
$$;

/* ---------------------------------------------------------------- */
/* Dev mode (D28): see the whole flow on your own account           */
/* ---------------------------------------------------------------- */

-- eligible: opens eligibility in your primary group (and sends Jaryd's DM);
-- activity: seeded founders read your group's last 10 days, with charges;
-- recap: writes this week's recap for your primary group now;
-- reset: removes your eligibility, welcome and dev charges.
create or replace function public.dev_peek_pool(p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := app.require_admin();
  v_group uuid := app.primary_group(me);
  n integer := 0;
  s record;
  d record;
begin
  if v_group is null then
    raise exception 'not_placed' using errcode = 'P0001';
  end if;
  if p_action = 'eligible' then
    insert into app.peek_pool_eligibility (user_id, group_id) values (me, v_group)
    on conflict (user_id, group_id) where to_at is null do nothing;
    perform app.peek_pool_welcome(me, v_group);
    return jsonb_build_object('message', 'You''re eligible in ' || app.group_label(v_group) || '. Check your DM from Jaryd.');
  elsif p_action = 'activity' then
    for s in
      select u.id, row_number() over () as i
      from auth.users u join public.profiles p on p.id = u.id
      where u.email like '%.htg.test' and p.banned_at is null and not app.is_member(u.id, v_group)
      order by random() limit 12
    loop
      if not exists (select 1 from app.subscription_events e where e.user_id = s.id and e.net_cents > 0 and e.event_at > now() - interval '30 days') then
        insert into app.subscription_events (user_id, type, product_id, event_at, price_cents, net_cents)
        values (s.id, 'RENEWAL', 'dev', now() - interval '3 days',
          case when s.i % 3 = 0 then 3900 else 1800 end, case when s.i % 3 = 0 then 3315 else 1530 end);
      end if;
      for d in
        select dq.question_date from public.daily_questions dq
        where dq.group_id = v_group and dq.question_date <= app.group_today(v_group)
        order by dq.question_date desc limit 10
      loop
        if random() < 0.55 then
          insert into public.peeks (user_id, group_id, question_date, source, created_at)
          values (s.id, v_group, d.question_date, 'ultimate',
            greatest(app.pp_month_start(app.pp_this_month()), now() - make_interval(mins => (random() * 60 * 24 * 6)::integer)))
          on conflict (user_id, group_id, question_date) do nothing;
          n := n + 1;
        end if;
      end loop;
      if s.i % 4 = 0 then
        update public.peeks set eavesdrop = true where user_id = s.id and group_id = v_group;
      end if;
    end loop;
    return jsonb_build_object('message', n || ' seeded peeks into ' || app.group_label(v_group) || '.');
  elsif p_action = 'recap' then
    perform app.group_recaps_weekly(v_group, date_trunc('week', now() at time zone 'UTC')::date);
    return jsonb_build_object('message', 'This week''s recap is in ' || app.group_label(v_group) || '.');
  elsif p_action = 'reset' then
    delete from app.peek_pool_eligibility where user_id = me;
    delete from app.peek_pool_welcomes where user_id = me;
    delete from app.subscription_events where user_id = me and product_id = 'dev';
    return jsonb_build_object('message', 'Peek Pool state reset for your account.');
  end if;
  raise exception 'bad_action' using errcode = '22023';
end;
$$;

/* ---------------------------------------------------------------- */
/* Grants + schedule                                                */
/* ---------------------------------------------------------------- */

revoke all on function
  app.peeks_mark_eavesdrop(), app.peek_pool_on(uuid), app.pp_pct(), app.pp_answers(uuid, uuid), app.pp_renewed(uuid),
  app.pp_eligible_at(uuid, uuid, timestamptz), app.pp_charge_cents(uuid, timestamptz),
  app.pp_reads(date, timestamptz), app.pp_answer_units(date, timestamptz, uuid), app.pp_group_pools(date, timestamptz),
  app.pp_answer_amounts(date, timestamptz, uuid), app.pp_member_shares(date, timestamptz, uuid),
  app.peek_pool_welcome(uuid, uuid), app.peek_pool_sync(uuid), app.on_peek_pool_signal(),
  app.peek_pool_close(date, uuid), app.peek_pool_close_due(), app.group_recaps_weekly(uuid, date),
  app.pp_chart(uuid, integer), app.pp_bands(uuid, date)
from public, anon, authenticated;

revoke all on function
  public.peek_pool_me(uuid), public.peek_pool_answers(uuid, date), public.peek_pool_history(uuid, integer, boolean),
  public.group_pool(uuid), public.group_recaps(uuid), public.group_recap(uuid), public.my_earnings(),
  public.admin_bounty_payouts_due(), public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text, uuid[]),
  public.admin_peek_pool(date), public.admin_peek_pool_boost(uuid, date, integer, text),
  public.admin_peek_pool_settings(boolean, integer, integer), public.admin_peek_pool_close(date), public.dev_peek_pool(text)
from public, anon;

grant execute on function
  public.peek_pool_me(uuid), public.peek_pool_answers(uuid, date), public.peek_pool_history(uuid, integer, boolean),
  public.group_pool(uuid), public.group_recaps(uuid), public.group_recap(uuid), public.my_earnings(),
  public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text, uuid[]),
  public.admin_peek_pool(date), public.admin_peek_pool_boost(uuid, date, integer, text),
  public.admin_peek_pool_settings(boolean, integer, integer), public.admin_peek_pool_close(date), public.dev_peek_pool(text)
to authenticated;

revoke execute on function public.admin_bounty_payouts_due() from authenticated;
grant execute on function
  public.admin_bounty_payouts_due(), public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text, uuid[]),
  public.admin_peek_pool(date)
to service_role;

do $$
begin
  perform cron.unschedule('htg-peek-pool-close');
exception when others then null;
end $$;
do $$
begin
  perform cron.schedule('htg-peek-pool-close', '10 0 1 * *', $cron$select app.peek_pool_close_due()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

do $$
begin
  perform cron.unschedule('htg-group-recaps');
exception when others then null;
end $$;
do $$
begin
  perform cron.schedule('htg-group-recaps', '0 14 * * 1', $cron$select app.group_recaps_weekly()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

-- Existing Pro/Ultimate founders who already qualify.
select app.peek_pool_sync(p.id) from public.profiles p where p.plan in ('pro', 'ultimate');
