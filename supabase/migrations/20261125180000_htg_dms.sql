-- htg.chat Phase 3: DMs [C8] and the Chats list [R3].
-- A new thread is a request until the other person replies or accepts.
-- Threads with the official account are always active.

create or replace function public.open_dm(p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  t uuid;
  official boolean;
begin
  if not app.can_dm(me, p_user) then
    raise exception 'cannot_dm' using errcode = '42501';
  end if;

  t := app.dm_thread_between(me, p_user);
  if t is not null then
    update public.dm_participants set hidden = false where thread_id = t and user_id = me;
    return t;
  end if;

  select bool_or(is_official) into official from public.profiles where id in (me, p_user);
  insert into public.dm_threads (user_a, user_b, is_official, status, created_by)
  values (least(me, p_user), greatest(me, p_user), coalesce(official, false), case when official then 'active' else 'request' end, me)
  returning id into t;
  insert into public.dm_participants (thread_id, user_id, accepted_at)
  values (t, me, now()), (t, p_user, case when official then now() end);
  return t;
end;
$$;

create or replace function public.send_dm(p_thread uuid, p_body text, p_media jsonb default '[]'::jsonb, p_quoted uuid default null)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  th public.dm_threads;
  other uuid;
  v_body text := btrim(coalesce(p_body, ''));
  snapshot jsonb;
  v_id uuid;
  item jsonb;
  i integer := 0;
begin
  select * into th from public.dm_threads where id = p_thread;
  if not found or not app.is_dm_participant(me, p_thread) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  other := case when th.user_a = me then th.user_b else th.user_a end;
  if app.is_blocked_pair(me, other) or exists (select 1 from public.profiles where id = other and banned_at is not null) then
    raise exception 'cannot_dm' using errcode = '42501';
  end if;
  if v_body = '' and coalesce(jsonb_array_length(p_media), 0) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  if coalesce(jsonb_array_length(p_media), 0) > 4 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  -- Quoting a group answer copies it, so the DM never widens who can read it.
  if p_quoted is not null then
    select jsonb_build_object(
      'body', m.body,
      'author_name', (select name from public.profiles where id = m.author_id),
      'question', dq.text,
      'group_label', app.group_label(m.group_id)
    ) into snapshot
    from public.messages m
    join public.daily_questions dq on dq.id = m.day_question_id
    where m.id = p_quoted and m.deleted_at is null and app.can_read_day(me, m.day_question_id);
    if snapshot is null then
      raise exception 'bad_quote' using errcode = 'P0001';
    end if;
  end if;

  insert into public.dm_messages (thread_id, sender_id, body, quoted_message_id, quote_snapshot)
  values (p_thread, me, v_body, p_quoted, snapshot)
  returning id into v_id;

  for item in select * from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) loop
    if (item ->> 'path') is null or (item ->> 'path') not like p_thread::text || '/' || me::text || '/%' then
      raise exception 'bad_media_path' using errcode = 'P0001';
    end if;
    insert into public.dm_media (dm_message_id, path, mime, width, height, sort)
    values (v_id, item ->> 'path', coalesce(item ->> 'mime', 'image/jpeg'), (item ->> 'width')::integer, (item ->> 'height')::integer, i);
    i := i + 1;
  end loop;

  -- Replying to a request accepts it.
  update public.dm_participants set accepted_at = coalesce(accepted_at, now()), hidden = false where thread_id = p_thread and user_id = me;
  update public.dm_participants set hidden = false where thread_id = p_thread and user_id = other;
  update public.dm_threads
  set last_message_at = now(),
      status = case when status = 'request' and created_by is distinct from me then 'active' else status end
  where id = p_thread;
  return v_id;
end;
$$;

create or replace function public.accept_dm(p_thread uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if not app.is_dm_participant(auth.uid(), p_thread) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  update public.dm_participants set accepted_at = coalesce(accepted_at, now()), hidden = false where thread_id = p_thread and user_id = auth.uid();
  update public.dm_threads set status = 'active' where id = p_thread;
end;
$$;

create or replace function public.react_dm(p_message uuid, p_emoji text)
returns boolean
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  if not exists (
    select 1 from public.dm_messages m
    where m.id = p_message and m.deleted_at is null and m.hidden_at is null and app.is_dm_participant(me, m.thread_id)
  ) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
  if char_length(coalesce(p_emoji, '')) not between 1 and 16 then
    raise exception 'bad_emoji' using errcode = 'P0001';
  end if;
  delete from public.dm_reactions where dm_message_id = p_message and user_id = me and emoji = p_emoji;
  if found then
    return false;
  end if;
  insert into public.dm_reactions (dm_message_id, user_id, emoji) values (p_message, me, p_emoji);
  return true;
end;
$$;

create or replace function public.delete_dm(p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  paths jsonb;
begin
  if not exists (select 1 from public.dm_messages where id = p_message and sender_id = auth.uid()) then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(path), '[]'::jsonb) into paths from public.dm_media where dm_message_id = p_message;
  delete from public.dm_media where dm_message_id = p_message;
  update public.dm_messages set body = '', quote_snapshot = null, deleted_at = coalesce(deleted_at, now()) where id = p_message;
  return paths;
end;
$$;

-- [R3] rows: the other person, last message, unread, request state.
create or replace function public.my_threads()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(row order by (row ->> 'is_official')::boolean desc, row ->> 'last_message_at' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', t.id,
      'is_official', t.is_official,
      'status', t.status,
      'is_request', t.status = 'request' and mine.accepted_at is null,
      'awaiting_reply', t.status = 'request' and t.created_by = auth.uid(),
      'muted', mine.muted,
      'last_message_at', t.last_message_at,
      'other', jsonb_build_object(
        'id', o.id,
        'name', o.name,
        'avatar_path', o.avatar_path,
        'is_official', o.is_official,
        'product_name', pr.name
      ),
      'last', (
        select jsonb_build_object('body', m.body, 'sender_id', m.sender_id, 'deleted', m.deleted_at is not null, 'has_media', exists (select 1 from public.dm_media d where d.dm_message_id = m.id))
        from public.dm_messages m
        where m.thread_id = t.id and (m.hidden_at is null or m.sender_id = auth.uid())
        order by m.created_at desc
        limit 1
      ),
      'unread', (
        select count(*) from public.dm_messages m
        where m.thread_id = t.id
          and m.sender_id is distinct from auth.uid()
          and m.hidden_at is null
          and m.created_at > coalesce(mine.last_read_at, '-infinity'::timestamptz)
      )
    ) as row
    from public.dm_participants mine
    join public.dm_threads t on t.id = mine.thread_id
    join public.profiles o on o.id = case when t.user_a = auth.uid() then t.user_b else t.user_a end
    left join public.products pr on pr.user_id = o.id
    where mine.user_id = auth.uid()
      and not mine.hidden
      and o.banned_at is null
      and not app.is_blocked_pair(auth.uid(), o.id)
  ) rows;
$$;

/* ---------------------------------------------------------------- */
/* Push                                                             */
/* ---------------------------------------------------------------- */

create or replace function app.on_dm_push()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
declare
  th public.dm_threads;
  p public.dm_participants;
  sender text;
begin
  select * into th from public.dm_threads where id = new.thread_id;
  -- Welcome messages written with the thread at sign-up stay quiet.
  if th.is_official and th.created_at = now() then
    return new;
  end if;
  select coalesce(nullif(name, ''), 'Someone') into sender from public.profiles where id = new.sender_id;

  for p in
    select * from public.dm_participants
    where thread_id = new.thread_id and user_id is distinct from new.sender_id and not muted
  loop
    if app.is_blocked_pair(p.user_id, new.sender_id) then
      continue;
    end if;
    perform app.enqueue_push(
      p.user_id,
      case when p.accepted_at is null then 'dm_request' else 'dm' end,
      'dm:' || new.thread_id,
      case when p.accepted_at is null then sender || ' wants to message you' else sender end,
      case when new.body = '' then 'Sent a photo' else left(new.body, 140) end,
      '/dm/' || new.thread_id
    );
  end loop;
  return new;
end;
$$;

create trigger dm_messages_push
  after insert on public.dm_messages
  for each row execute function app.on_dm_push();

/* ---------------------------------------------------------------- */
/* Grants                                                           */
/* ---------------------------------------------------------------- */

revoke all on function app.on_dm_push() from public;

revoke all on function
  public.open_dm(uuid), public.send_dm(uuid, text, jsonb, uuid), public.accept_dm(uuid),
  public.react_dm(uuid, text), public.delete_dm(uuid), public.my_threads()
from public, anon;

grant execute on function
  public.open_dm(uuid), public.send_dm(uuid, text, jsonb, uuid), public.accept_dm(uuid),
  public.react_dm(uuid, text), public.delete_dm(uuid), public.my_threads()
to authenticated;
