-- htg.chat: Admin Broadcast DM (hermannjaryd@gmail.com only).
--
-- Lets Jaryd open a single "Broadcast DM" thread from the Private tab and send a
-- normal 1-to-1 DM (text and/or attachments) to every real, non-banned, non-blocked
-- founder. Each recipient receives a regular dm_messages row in their thread with
-- Jaryd, firing the standard dm push trigger and unread counter, while Jaryd keeps
-- a clean broadcast history in public.dm_broadcasts.

create or replace function app.can_broadcast_dm(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
    select 1
    from public.profiles p
    join auth.users u on u.id = p.id
    where p.id = p_user
      and p.is_admin
      and p.banned_at is null
      and lower(u.email) = 'hermannjaryd@gmail.com'
  );
$$;

revoke all on function app.can_broadcast_dm(uuid) from public, anon;
grant execute on function app.can_broadcast_dm(uuid) to authenticated;

-- Eligible recipients for a broadcast: real, active founders excluding sender,
-- banned accounts, fixture/seed/review accounts, and blocked pairs.
create or replace function app.broadcast_recipients(p_sender uuid)
returns table(user_id uuid)
language sql
stable
security definer
set search_path = public, app
as $$
  select p.id
  from public.profiles p
  where p.id <> p_sender
    and p.banned_at is null
    and not app.is_fixture_user(p.id)
    and not app.is_blocked_pair(p_sender, p.id);
$$;

revoke all on function app.broadcast_recipients(uuid) from public, anon, authenticated;

create table if not exists public.dm_broadcasts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null default '',
  media jsonb not null default '[]'::jsonb,
  recipient_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists dm_broadcasts_created_idx
  on public.dm_broadcasts (created_at desc);

alter table public.dm_broadcasts enable row level security;

create policy "Only the broadcast admin reads broadcast history"
  on public.dm_broadcasts for select to authenticated
  using (app.can_broadcast_dm((select auth.uid())));

-- Shared storage folder for broadcast DM attachments uses a fixed valid UUID
-- ('00000000-0000-0000-0000-000000000001') so existing dm-media RLS policies that
-- cast (storage.foldername(name))[1]::uuid evaluate cleanly without cast errors.
-- Broadcast attachments are uploaded once and referenced by each recipient's dm_media row,
-- so relax dm_media_path_key for the shared broadcast folder while keeping uniqueness for
-- regular 1-to-1 DM media.
alter table public.dm_media drop constraint if exists dm_media_path_key;
create unique index if not exists dm_media_path_unique_non_broadcast
  on public.dm_media (path)
  where path is not null and path not like '00000000-0000-0000-0000-000000000001/%';
create index if not exists dm_media_path_idx
  on public.dm_media (path)
  where path is not null;
create index if not exists dm_media_poster_path_idx
  on public.dm_media (poster_path)
  where poster_path is not null;

create policy "Broadcast admin uploads broadcast DM media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'dm-media'
    and (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and app.can_broadcast_dm((select auth.uid()))
  );

create policy "Recipients and broadcast admin read broadcast DM media"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'dm-media'
    and (storage.foldername(name))[1] = '00000000-0000-0000-0000-000000000001'
    and (
      app.can_broadcast_dm((select auth.uid()))
      or exists (
        select 1
        from public.dm_media dm
        join public.dm_messages m on m.id = dm.dm_message_id
        where (dm.path = name or dm.poster_path = name)
          and app.is_dm_participant((select auth.uid()), m.thread_id)
      )
    )
  );

-- Deleting a single recipient's copy of a broadcast DM must not remove the shared
-- storage object used by every other recipient and the broadcast history.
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
  where dm.dm_message_id = p_message
    and p is not null
    and p not like '00000000-0000-0000-0000-000000000001/%';
  delete from public.dm_media where dm_message_id = p_message;
  update public.dm_messages
  set body = '', quote_snapshot = null, deleted_at = coalesce(deleted_at, now())
  where id = p_message;
  return paths;
end;
$$;

create or replace function public.admin_broadcast_preview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_count integer;
  v_broadcasts jsonb;
begin
  if me is null or not app.can_broadcast_dm(me) then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  select count(*)::integer into v_count
  from app.broadcast_recipients(me);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'sender_id', b.sender_id,
        'body', b.body,
        'media', b.media,
        'recipient_count', b.recipient_count,
        'created_at', b.created_at
      )
      order by b.created_at asc
    ),
    '[]'::jsonb
  )
  into v_broadcasts
  from (
    select id, sender_id, body, media, recipient_count, created_at
    from public.dm_broadcasts
    order by created_at desc
    limit 100
  ) b;

  return jsonb_build_object(
    'recipient_count', v_count,
    'broadcasts', v_broadcasts
  );
end;
$$;

create or replace function public.admin_broadcast_dm(
  p_body text,
  p_media jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_folder constant text := '00000000-0000-0000-0000-000000000001';
  v_cleaned jsonb := '[]'::jsonb;
  v_item jsonb;
  v_m jsonb;
  v_is_official boolean;
  v_recipient uuid;
  v_a uuid;
  v_b uuid;
  v_thread uuid;
  v_msg_id uuid;
  v_idx integer;
  v_count integer := 0;
  v_broadcast_id uuid;
  v_created_at timestamptz := now();
begin
  if me is null or not app.can_broadcast_dm(me) then
    raise exception 'not_admin' using errcode = '42501';
  end if;

  if p_media is not null and jsonb_typeof(p_media) <> 'array' then
    raise exception 'bad_media' using errcode = 'P0001';
  end if;

  if v_body = '' and coalesce(jsonb_array_length(p_media), 0) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;

  if coalesce(jsonb_array_length(p_media), 0) > 4 then
    raise exception 'too_many_images' using errcode = 'P0001';
  end if;

  if v_body <> '' then
    perform app.assert_clean(v_body);
  end if;

  if p_media is not null and jsonb_array_length(p_media) > 0 then
    for v_item in select * from jsonb_array_elements(p_media) loop
      v_m := app.clean_media_item(v_item, v_folder || '/' || me::text || '/');
      v_cleaned := v_cleaned || jsonb_build_array(v_m);
    end loop;
  end if;

  select coalesce(is_official, false) into v_is_official
  from public.profiles
  where id = me;

  for v_recipient in select r.user_id from app.broadcast_recipients(me) r loop
    v_a := least(me, v_recipient);
    v_b := greatest(me, v_recipient);

    select id into v_thread
    from public.dm_threads
    where user_a = v_a and user_b = v_b;

    if v_thread is null then
      -- Set created_at slightly in the past so app.on_dm_push() treats this as a
      -- real message rather than the silent signup welcome thread.
      insert into public.dm_threads (user_a, user_b, is_official, status, created_by, last_message_at, created_at)
      values (v_a, v_b, v_is_official, 'active', me, v_created_at, v_created_at - interval '1 second')
      returning id into v_thread;

      insert into public.dm_participants (thread_id, user_id, accepted_at, hidden, last_read_at)
      values
        (v_thread, me, v_created_at, false, v_created_at),
        (v_thread, v_recipient, v_created_at, false, '1970-01-01'::timestamptz)
      on conflict (thread_id, user_id) do nothing;
    else
      update public.dm_threads
      set status = 'active',
          last_message_at = v_created_at
      where id = v_thread;

      insert into public.dm_participants (thread_id, user_id, accepted_at, hidden, last_read_at)
      values (v_thread, me, v_created_at, false, v_created_at)
      on conflict (thread_id, user_id) do update
        set accepted_at = coalesce(public.dm_participants.accepted_at, excluded.accepted_at),
            last_read_at = greatest(coalesce(public.dm_participants.last_read_at, '1970-01-01'::timestamptz), excluded.last_read_at);

      insert into public.dm_participants (thread_id, user_id, accepted_at, hidden, last_read_at)
      values (v_thread, v_recipient, v_created_at, false, '1970-01-01'::timestamptz)
      on conflict (thread_id, user_id) do update
        set accepted_at = coalesce(public.dm_participants.accepted_at, excluded.accepted_at),
            hidden = false;
    end if;

    insert into public.dm_messages (thread_id, sender_id, body)
    values (v_thread, me, v_body)
    returning id into v_msg_id;

    if jsonb_array_length(v_cleaned) > 0 then
      v_idx := 0;
      for v_m in select * from jsonb_array_elements(v_cleaned) loop
        insert into public.dm_media (
          dm_message_id, path, mime, width, height, sort, kind, name,
          size_bytes, duration_ms, poster_path, url, preview_url, giphy_id
        )
        values (
          v_msg_id, v_m ->> 'path', v_m ->> 'mime',
          (v_m ->> 'width')::integer, (v_m ->> 'height')::integer, v_idx,
          v_m ->> 'kind', v_m ->> 'name', (v_m ->> 'size_bytes')::bigint,
          (v_m ->> 'duration_ms')::integer, v_m ->> 'poster_path',
          v_m ->> 'url', v_m ->> 'preview_url', v_m ->> 'giphy_id'
        );
        v_idx := v_idx + 1;
      end loop;
    end if;

    v_count := v_count + 1;
  end loop;

  insert into public.dm_broadcasts (sender_id, body, media, recipient_count, created_at)
  values (me, v_body, v_cleaned, v_count, v_created_at)
  returning id into v_broadcast_id;

  return jsonb_build_object(
    'id', v_broadcast_id,
    'recipient_count', v_count,
    'created_at', v_created_at
  );
end;
$$;

grant execute on function public.admin_broadcast_preview() to authenticated;
grant execute on function public.admin_broadcast_dm(text, jsonb) to authenticated;
