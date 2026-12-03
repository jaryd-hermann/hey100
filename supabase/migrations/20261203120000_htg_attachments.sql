-- htg.chat attachments (D44): group and DM messages carry images, videos,
-- documents and GIPHY GIFs. Files live in the existing private buckets under
-- {group|thread}/{user}/ and are read the same way as images (signed URLs,
-- message-gated storage policy). GIFs are not re-uploaded: the row keeps the
-- GIPHY id and media URL, and only giphy.com media hosts are accepted.

/* ---------------------------------------------------------------- */
/* Buckets: 1 GB videos and documents                               */
/* ---------------------------------------------------------------- */

-- A bucket limit can't exceed the project's global upload limit (Storage
-- settings in the dashboard); uploads over the global limit still fail.
update storage.buckets
set file_size_limit = 1073741824,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif',
      'video/mp4', 'video/quicktime', 'video/x-m4v', 'video/webm',
      'application/pdf', 'text/plain', 'text/csv', 'text/markdown', 'application/json', 'application/rtf',
      'application/zip', 'application/octet-stream',
      'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.apple.keynote', 'application/vnd.apple.pages', 'application/vnd.apple.numbers'
    ]
where id in ('message-media', 'dm-media');

/* ---------------------------------------------------------------- */
/* Media rows                                                       */
/* ---------------------------------------------------------------- */

alter table public.message_media
  alter column path drop not null,
  add column kind text not null default 'image' check (kind in ('image', 'video', 'gif', 'file')),
  add column name text check (char_length(name) <= 200),
  add column size_bytes bigint check (size_bytes between 0 and 1073741824),
  add column duration_ms integer check (duration_ms >= 0),
  add column poster_path text,
  add column url text,
  add column preview_url text,
  add column giphy_id text,
  add constraint message_media_source check ((kind = 'gif') = (path is null) and (kind <> 'gif' or url is not null));

create index message_media_poster_idx on public.message_media (poster_path) where poster_path is not null;

alter table public.dm_media
  alter column path drop not null,
  add column kind text not null default 'image' check (kind in ('image', 'video', 'gif', 'file')),
  add column name text check (char_length(name) <= 200),
  add column size_bytes bigint check (size_bytes between 0 and 1073741824),
  add column duration_ms integer check (duration_ms >= 0),
  add column poster_path text,
  add column url text,
  add column preview_url text,
  add column giphy_id text,
  add constraint dm_media_source check ((kind = 'gif') = (path is null) and (kind <> 'gif' or url is not null));

create index dm_media_message_idx on public.dm_media (dm_message_id, sort);

-- One attachment, validated and normalised. Files must sit under p_prefix
-- ({group}/{user}/ or {thread}/{user}/), GIFs must come from GIPHY.
create or replace function app.clean_media_item(p_item jsonb, p_prefix text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_kind text := coalesce(p_item ->> 'kind', 'image');
  v_name text := nullif(btrim(coalesce(p_item ->> 'name', '')), '');
  v_size bigint := (p_item ->> 'size_bytes')::bigint;
  giphy text := '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/._?=&%-]+$';
begin
  if v_kind not in ('image', 'video', 'gif', 'file') then
    raise exception 'bad_media' using errcode = 'P0001';
  end if;
  if v_size is not null and (v_size < 0 or v_size > 1073741824) then
    raise exception 'file_too_large' using errcode = 'P0001';
  end if;
  if v_name is not null then
    v_name := left(v_name, 200);
    perform app.assert_clean(v_name);
  end if;

  if v_kind = 'gif' then
    if coalesce(p_item ->> 'url', '') !~ giphy
      or (p_item ->> 'preview_url' is not null and p_item ->> 'preview_url' !~ giphy)
      or coalesce(p_item ->> 'giphy_id', '') !~ '^[A-Za-z0-9]{1,64}$' then
      raise exception 'bad_gif' using errcode = 'P0001';
    end if;
    return jsonb_build_object(
      'kind', 'gif', 'path', null, 'mime', 'image/gif',
      'url', p_item ->> 'url', 'preview_url', p_item ->> 'preview_url', 'giphy_id', p_item ->> 'giphy_id',
      'width', (p_item ->> 'width')::integer, 'height', (p_item ->> 'height')::integer, 'name', v_name
    );
  end if;

  if (p_item ->> 'path') is null or (p_item ->> 'path') not like p_prefix || '%'
    or (p_item ->> 'poster_path' is not null and (p_item ->> 'poster_path') not like p_prefix || '%') then
    raise exception 'bad_media_path' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'kind', v_kind,
    'path', p_item ->> 'path',
    'mime', coalesce(p_item ->> 'mime', case v_kind when 'video' then 'video/mp4' when 'file' then 'application/octet-stream' else 'image/jpeg' end),
    'width', (p_item ->> 'width')::integer,
    'height', (p_item ->> 'height')::integer,
    'name', v_name,
    'size_bytes', v_size,
    'duration_ms', (p_item ->> 'duration_ms')::integer,
    'poster_path', case when v_kind = 'video' then p_item ->> 'poster_path' end
  );
end;
$$;

-- Same signature as before, so post_answer and post_message pick it up.
create or replace function app.attach_media(p_message uuid, p_group uuid, p_user uuid, p_media jsonb)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  item jsonb;
  m jsonb;
  i integer := 0;
begin
  if p_media is null or jsonb_typeof(p_media) <> 'array' then
    return;
  end if;
  if jsonb_array_length(p_media) > 4 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;

  for item in select * from jsonb_array_elements(p_media) loop
    m := app.clean_media_item(item, p_group::text || '/' || p_user::text || '/');
    insert into public.message_media (message_id, path, mime, width, height, sort, kind, name, size_bytes, duration_ms, poster_path, url, preview_url, giphy_id)
    values (
      p_message, m ->> 'path', m ->> 'mime', (m ->> 'width')::integer, (m ->> 'height')::integer, i,
      m ->> 'kind', m ->> 'name', (m ->> 'size_bytes')::bigint, (m ->> 'duration_ms')::integer,
      m ->> 'poster_path', m ->> 'url', m ->> 'preview_url', m ->> 'giphy_id'
    );
    i := i + 1;
  end loop;
end;
$$;

create or replace function app.attach_dm_media(p_message uuid, p_thread uuid, p_user uuid, p_media jsonb)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  item jsonb;
  m jsonb;
  i integer := 0;
begin
  if p_media is null or jsonb_typeof(p_media) <> 'array' then
    return;
  end if;
  if jsonb_array_length(p_media) > 4 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;

  for item in select * from jsonb_array_elements(p_media) loop
    m := app.clean_media_item(item, p_thread::text || '/' || p_user::text || '/');
    insert into public.dm_media (dm_message_id, path, mime, width, height, sort, kind, name, size_bytes, duration_ms, poster_path, url, preview_url, giphy_id)
    values (
      p_message, m ->> 'path', m ->> 'mime', (m ->> 'width')::integer, (m ->> 'height')::integer, i,
      m ->> 'kind', m ->> 'name', (m ->> 'size_bytes')::bigint, (m ->> 'duration_ms')::integer,
      m ->> 'poster_path', m ->> 'url', m ->> 'preview_url', m ->> 'giphy_id'
    );
    i := i + 1;
  end loop;
end;
$$;

revoke all on function app.clean_media_item(jsonb, text), app.attach_media(uuid, uuid, uuid, jsonb), app.attach_dm_media(uuid, uuid, uuid, jsonb)
from public, anon, authenticated;

/* ---------------------------------------------------------------- */
/* send_dm: media through attach_dm_media (body otherwise unchanged) */
/* ---------------------------------------------------------------- */

create or replace function public.send_dm(
  p_thread uuid,
  p_body text,
  p_media jsonb default '[]'::jsonb,
  p_quoted uuid default null,
  p_reply_to uuid default null
)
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
  reply jsonb;
  v_id uuid;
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

  -- Replying to a message in this thread keeps a copy, so the reply still reads if the original is deleted.
  if p_reply_to is not null then
    select jsonb_build_object(
      'body', left(dm.body, 300),
      'sender_id', dm.sender_id,
      'sender_name', (select name from public.profiles where id = dm.sender_id),
      'has_media', exists (select 1 from public.dm_media x where x.dm_message_id = dm.id),
      'media_kind', (select x.kind from public.dm_media x where x.dm_message_id = dm.id order by x.sort limit 1)
    ) into reply
    from public.dm_messages dm
    where dm.id = p_reply_to and dm.thread_id = p_thread and dm.deleted_at is null;
    if reply is null then
      raise exception 'bad_reply' using errcode = 'P0001';
    end if;
  end if;

  insert into public.dm_messages (thread_id, sender_id, body, quoted_message_id, quote_snapshot, reply_to_id, reply_snapshot)
  values (p_thread, me, v_body, p_quoted, snapshot, p_reply_to, reply)
  returning id into v_id;

  perform app.attach_dm_media(v_id, p_thread, me, p_media);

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

/* ---------------------------------------------------------------- */
/* Deleting returns every stored file, posters included              */
/* ---------------------------------------------------------------- */

create or replace function public.delete_message(p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  paths jsonb;
begin
  if not exists (select 1 from public.messages where id = p_message and author_id = me) then
    raise exception 'not_yours' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(p), '[]'::jsonb) into paths
  from public.message_media mm, unnest(array[mm.path, mm.poster_path]) p
  where mm.message_id = p_message and p is not null;
  delete from public.message_media where message_id = p_message;
  update public.messages set body = '', deleted_at = coalesce(deleted_at, now()) where id = p_message;
  return paths;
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
  select coalesce(jsonb_agg(p), '[]'::jsonb) into paths
  from public.dm_media dm, unnest(array[dm.path, dm.poster_path]) p
  where dm.dm_message_id = p_message and p is not null;
  delete from public.dm_media where dm_message_id = p_message;
  update public.dm_messages set body = '', quote_snapshot = null, deleted_at = coalesce(deleted_at, now()) where id = p_message;
  return paths;
end;
$$;

-- Account deletion: same as before, plus posters, and DM media rows go with their files.
create or replace function app.scrub_user_content(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  media_paths text[];
  dm_paths text[];
  mine uuid[];
  mine_dm uuid[];
begin
  select coalesce(array_agg(id), '{}') into mine from public.messages where author_id = p_user;
  select coalesce(array_agg(id), '{}') into mine_dm from public.dm_messages where sender_id = p_user;

  select coalesce(array_agg(p), '{}') into media_paths
  from public.message_media mm, unnest(array[mm.path, mm.poster_path]) p
  where mm.message_id = any (mine) and p is not null;

  select coalesce(array_agg(p), '{}') into dm_paths
  from public.dm_media dm, unnest(array[dm.path, dm.poster_path]) p
  where dm.dm_message_id = any (mine_dm) and p is not null;

  delete from public.message_media where message_id = any (mine);
  delete from public.dm_media where dm_message_id = any (mine_dm);

  update public.messages
  set body = '', deleted_at = coalesce(deleted_at, now())
  where author_id = p_user;

  update public.dm_messages
  set body = '', quote_snapshot = null, reply_snapshot = null, deleted_at = coalesce(deleted_at, now())
  where sender_id = p_user;

  -- Copies in other people's rows.
  delete from public.bookmarks where message_id = any (mine);
  delete from public.answer_shares where message_id = any (mine);
  delete from public.tldr_items where message_id = any (mine);
  update public.dm_messages set quote_snapshot = null where quoted_message_id = any (mine);
  update public.dm_messages set reply_snapshot = null where reply_to_id = any (mine_dm);
  update public.tldr_asks a
  set citations = coalesce((
    select jsonb_agg(c)
    from jsonb_array_elements(a.citations) c
    where not ((c ->> 'message_id')::uuid = any (mine))
  ), '[]'::jsonb)
  where exists (
    select 1 from jsonb_array_elements(a.citations) c where (c ->> 'message_id')::uuid = any (mine)
  );

  delete from public.revenue_secrets where user_id = p_user;

  return jsonb_build_object('message_media', to_jsonb(media_paths), 'dm_media', to_jsonb(dm_paths));
end;
$$;

/* ---------------------------------------------------------------- */
/* Storage: video posters follow their message                      */
/* ---------------------------------------------------------------- */

drop policy if exists "Group media follows message access" on storage.objects;
create policy "Group media follows message access"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'message-media'
    and (
      (storage.foldername(name))[2] = (select auth.uid())::text
      or exists (select 1 from public.message_media mm where mm.path = storage.objects.name)
      or exists (select 1 from public.message_media mm where mm.poster_path = storage.objects.name)
    )
  );
