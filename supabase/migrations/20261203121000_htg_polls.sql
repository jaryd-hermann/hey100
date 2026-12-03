-- htg.chat polls (D45): group chats only, never DMs. A poll is a chat message
-- (body = the question) with a polls row, so it inherits everything messages
-- already have: answer-to-unlock, peek reads, hide/ban, report ('message'),
-- delete, account scrub, block collapse. Votes are never readable directly;
-- poll_results returns counts, your own votes, and voter faces only when the
-- poll doesn't hide them. polls.version bumps on every change so Realtime
-- (which carries no voter ids) tells open rooms to refetch.

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.messages (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  allow_multiple boolean not null default false,
  allow_add_options boolean not null default false,
  hide_voters boolean not null default false,
  ends_at timestamptz,
  closed_at timestamptz,
  version integer not null default 0,
  created_at timestamptz not null default now()
);

create index polls_group_idx on public.polls (group_id);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 100),
  added_by uuid references public.profiles (id) on delete set null,
  sort smallint not null default 0,
  created_at timestamptz not null default now()
);

create unique index poll_options_body_key on public.poll_options (poll_id, lower(body));

create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (option_id, user_id)
);

create index poll_votes_poll_user_idx on public.poll_votes (poll_id, user_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

revoke all on public.polls, public.poll_options, public.poll_votes from anon, authenticated;
grant select on public.polls, public.poll_options, public.poll_votes to authenticated;

-- Subqueries on messages run through its RLS: a poll is readable exactly when its message is.
create policy "Polls on readable messages"
  on public.polls for select to authenticated
  using (exists (select 1 from public.messages m where m.id = polls.message_id));

create policy "Options on readable polls"
  on public.poll_options for select to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_options.poll_id));

-- Other people's votes only leave Postgres through poll_results.
create policy "People see their own votes"
  on public.poll_votes for select to authenticated
  using (user_id = (select auth.uid()));

/* ---------------------------------------------------------------- */
/* Read model                                                       */
/* ---------------------------------------------------------------- */

create or replace function app.poll_closed(p public.polls)
returns boolean
language sql
stable
as $$
  select p.closed_at is not null or (p.ends_at is not null and p.ends_at <= now());
$$;

-- One poll as p_user may see it. Callers check the message is readable first.
create or replace function app.poll_json(p_poll uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  p public.polls;
  m public.messages;
  closed boolean;
  writable boolean;
begin
  select * into p from public.polls where id = p_poll;
  if not found then
    return null;
  end if;
  select * into m from public.messages where id = p.message_id;
  closed := app.poll_closed(p);
  writable := not closed and m.deleted_at is null and m.hidden_at is null
    and app.can_post(p_user, p.group_id) and app.can_read_day(p_user, m.day_question_id);

  return jsonb_build_object(
    'poll_id', p.id,
    'message_id', p.message_id,
    'author_id', p.author_id,
    'allow_multiple', p.allow_multiple,
    'allow_add_options', p.allow_add_options,
    'hide_voters', p.hide_voters,
    'ends_at', p.ends_at,
    'closed', closed,
    'can_vote', writable,
    'can_add_option', writable and (p.allow_add_options or p.author_id = p_user)
      and (select count(*) from public.poll_options o where o.poll_id = p.id) < 12,
    'can_close', not closed and p.author_id = p_user,
    'voters_total', (select count(distinct v.user_id) from public.poll_votes v where v.poll_id = p.id),
    'my_votes', coalesce((select jsonb_agg(v.option_id) from public.poll_votes v where v.poll_id = p.id and v.user_id = p_user), '[]'::jsonb),
    'options', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id,
        'body', o.body,
        'votes', (select count(*) from public.poll_votes v where v.option_id = o.id),
        'voters', case when p.hide_voters then null else coalesce((
          select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'avatar_path', pr.avatar_path) order by v.created_at)
          from (
            select v.user_id, v.created_at from public.poll_votes v
            where v.option_id = o.id and not app.is_blocked_pair(p_user, v.user_id)
            order by v.created_at
            limit 12
          ) v
          join public.profiles pr on pr.id = v.user_id
        ), '[]'::jsonb) end
      ) order by o.sort, o.created_at)
      from public.poll_options o
      where o.poll_id = p.id
    ), '[]'::jsonb)
  );
end;
$$;

-- Polls for a page of messages. Same read rule as the messages policy.
create or replace function public.poll_results(p_messages uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(app.poll_json(p.id, auth.uid())), '[]'::jsonb)
  from public.polls p
  join public.messages m on m.id = p.message_id
  where p.message_id = any (p_messages)
    and (m.author_id = auth.uid() or (m.hidden_at is null and app.can_read_day(auth.uid(), m.day_question_id)));
$$;

/* ---------------------------------------------------------------- */
/* Writes                                                           */
/* ---------------------------------------------------------------- */

-- Posting a poll follows post_message: members who answered today, into today.
create or replace function public.create_poll(
  p_group uuid,
  p_question text,
  p_options text[],
  p_allow_multiple boolean default false,
  p_allow_add_options boolean default false,
  p_hide_voters boolean default false,
  p_ends_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_question text := btrim(coalesce(p_question, ''));
  opts text[];
  opt text;
  day uuid;
  v_message uuid;
  v_poll uuid;
  i integer := 0;
begin
  if not app.can_post(me, p_group) then
    raise exception 'cannot_post' using errcode = '42501';
  end if;
  if v_question = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_question) > 300 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_question);

  select coalesce(array_agg(t order by ord), '{}') into opts
  from (
    select distinct on (lower(btrim(o))) btrim(o) as t, ord
    from unnest(coalesce(p_options, '{}')) with ordinality as x(o, ord)
    where btrim(o) <> ''
    order by lower(btrim(o)), ord
  ) d;
  if cardinality(opts) < 2 or cardinality(opts) > 12 then
    raise exception 'poll_options' using errcode = 'P0001';
  end if;
  foreach opt in array opts loop
    if char_length(opt) > 100 then
      raise exception 'too_long' using errcode = 'P0001';
    end if;
    perform app.assert_clean(opt);
  end loop;

  if p_ends_at is not null and (p_ends_at < now() + interval '1 minute' or p_ends_at > now() + interval '31 days') then
    raise exception 'bad_end_time' using errcode = 'P0001';
  end if;

  day := app.ensure_today_question(p_group);
  if not app.has_answered(me, day) then
    raise exception 'answer_first' using errcode = 'P0001';
  end if;

  insert into public.messages (group_id, author_id, day_question_id, kind, body)
  values (p_group, me, day, 'chat', v_question)
  returning id into v_message;

  insert into public.polls (message_id, group_id, author_id, allow_multiple, allow_add_options, hide_voters, ends_at)
  values (v_message, p_group, me, coalesce(p_allow_multiple, false), coalesce(p_allow_add_options, false), coalesce(p_hide_voters, false), p_ends_at)
  returning id into v_poll;

  foreach opt in array opts loop
    insert into public.poll_options (poll_id, body, added_by, sort) values (v_poll, opt, me, i);
    i := i + 1;
  end loop;
  return v_message;
end;
$$;

-- The poll, if p_user may vote or add to it right now.
create or replace function app.writable_poll(p_poll uuid, p_user uuid)
returns public.polls
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  p public.polls;
  m public.messages;
begin
  select * into p from public.polls where id = p_poll;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  select * into m from public.messages where id = p.message_id;
  if m.deleted_at is not null or m.hidden_at is not null then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if not app.can_post(p_user, p.group_id) or not app.can_read_day(p_user, m.day_question_id) then
    raise exception 'cannot_vote' using errcode = '42501';
  end if;
  if app.poll_closed(p) then
    raise exception 'poll_closed' using errcode = 'P0001';
  end if;
  return p;
end;
$$;

-- Sets your votes to exactly p_options (empty = take your vote back).
create or replace function public.vote_poll(p_poll uuid, p_options uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  p public.polls;
  picks uuid[] := coalesce((select array_agg(distinct x) from unnest(p_options) x where x is not null), '{}');
begin
  p := app.writable_poll(p_poll, me);
  if exists (select 1 from unnest(picks) x where not exists (select 1 from public.poll_options o where o.id = x and o.poll_id = p.id)) then
    raise exception 'bad_option' using errcode = 'P0001';
  end if;
  if not p.allow_multiple and cardinality(picks) > 1 then
    raise exception 'single_choice' using errcode = 'P0001';
  end if;

  delete from public.poll_votes where poll_id = p.id and user_id = me and not (option_id = any (picks));
  insert into public.poll_votes (poll_id, option_id, user_id)
  select p.id, x, me from unnest(picks) x
  on conflict do nothing;
  update public.polls set version = version + 1 where id = p.id;
  return app.poll_json(p.id, me);
end;
$$;

create or replace function public.add_poll_option(p_poll uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  p public.polls;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  p := app.writable_poll(p_poll, me);
  if not p.allow_add_options and p.author_id is distinct from me then
    raise exception 'no_new_options' using errcode = '42501';
  end if;
  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 100 then
    raise exception 'too_long' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);
  if (select count(*) from public.poll_options where poll_id = p.id) >= 12 then
    raise exception 'poll_full' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.poll_options where poll_id = p.id and lower(body) = lower(v_body)) then
    raise exception 'duplicate_option' using errcode = 'P0001';
  end if;

  insert into public.poll_options (poll_id, body, added_by, sort)
  values (p.id, v_body, me, (select coalesce(max(sort), -1) + 1 from public.poll_options where poll_id = p.id))
  returning id into v_id;
  update public.polls set version = version + 1 where id = p.id;
  return v_id;
end;
$$;

create or replace function public.close_poll(p_poll uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  update public.polls
  set closed_at = coalesce(closed_at, now()), version = version + 1
  where id = p_poll and (author_id = me or app.is_admin(me));
  if not found then
    raise exception 'not_yours' using errcode = '42501';
  end if;
end;
$$;

-- A poll's question can't change under its votes.
create or replace function public.edit_message(p_message uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  m public.messages;
  v_body text := btrim(coalesce(p_body, ''));
begin
  select * into m from public.messages where id = p_message;
  if not found or m.author_id is distinct from me or m.deleted_at is not null then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  if exists (select 1 from public.polls where message_id = p_message) then
    raise exception 'cannot_edit_poll' using errcode = 'P0001';
  end if;
  if m.created_at < now() - make_interval(mins => app.setting_int('answer_edit_minutes')) then
    raise exception 'edit_window_closed' using errcode = 'P0001';
  end if;
  if v_body = '' then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  update public.messages set body = v_body, edited_at = now() where id = p_message;
end;
$$;

/* ---------------------------------------------------------------- */
/* Grants + Realtime                                                */
/* ---------------------------------------------------------------- */

revoke all on function app.poll_closed(public.polls), app.poll_json(uuid, uuid), app.writable_poll(uuid, uuid)
from public, anon, authenticated;

revoke all on function
  public.poll_results(uuid[]),
  public.create_poll(uuid, text, text[], boolean, boolean, boolean, timestamptz),
  public.vote_poll(uuid, uuid[]),
  public.add_poll_option(uuid, text),
  public.close_poll(uuid)
from public, anon;

grant execute on function
  public.poll_results(uuid[]),
  public.create_poll(uuid, text, text[], boolean, boolean, boolean, timestamptz),
  public.vote_poll(uuid, uuid[]),
  public.add_poll_option(uuid, text),
  public.close_poll(uuid)
to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.polls;
exception when others then
  null;
end;
$$;
