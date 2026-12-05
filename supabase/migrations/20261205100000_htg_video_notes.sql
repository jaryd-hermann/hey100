-- htg.chat media fixes + video notes (D44).
--
-- 1. iOS reports video duration as fractional milliseconds (5431.333) and some
--    pickers send fractional sizes, and `'5431.333'::integer` raises
--    invalid_text_representation, so every picked video failed in post_* /
--    send_dm after it had already uploaded. Numbers are now rounded.
-- 2. `video_note`: a round talking-head video, DMs only. Stored like a video
--    (path + poster in dm-media under {thread}/{user}/), at most ~60 s.
--    Group media keeps rejecting it.

create or replace function app.media_int(p text)
returns bigint
language sql
immutable
as $$
  select case
    when p ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' and abs(p::numeric) < 9.2e18 then round(p::numeric)::bigint
  end
$$;

revoke all on function app.media_int(text) from public, anon, authenticated;

alter table public.dm_media drop constraint dm_media_kind_check;
alter table public.dm_media
  add constraint dm_media_kind_check check (kind in ('image', 'video', 'video_note', 'gif', 'file'));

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
  v_size bigint := app.media_int(p_item ->> 'size_bytes');
  v_width bigint := app.media_int(p_item ->> 'width');
  v_height bigint := app.media_int(p_item ->> 'height');
  v_duration bigint := app.media_int(p_item ->> 'duration_ms');
  v_mime text := p_item ->> 'mime';
  giphy text := '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/._?=&%-]+$';
begin
  if v_kind not in ('image', 'video', 'video_note', 'gif', 'file') then
    raise exception 'bad_media' using errcode = 'P0001';
  end if;
  if v_size is not null and (v_size < 0 or v_size > 1073741824) then
    raise exception 'file_too_large' using errcode = 'P0001';
  end if;
  if v_width is not null and (v_width < 0 or v_width > 100000) then v_width := null; end if;
  if v_height is not null and (v_height < 0 or v_height > 100000) then v_height := null; end if;
  if v_duration is not null and (v_duration < 0 or v_duration > 2147483647) then v_duration := null; end if;
  if v_name is not null then
    v_name := left(v_name, 200);
    perform app.assert_clean(v_name);
  end if;

  if v_kind = 'video_note' then
    if v_mime is not null and v_mime not like 'video/%' then
      raise exception 'bad_media' using errcode = 'P0001';
    end if;
    if v_duration is not null and v_duration > 65000 then
      raise exception 'video_note_too_long' using errcode = 'P0001';
    end if;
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
      'width', v_width, 'height', v_height, 'name', v_name
    );
  end if;

  if (p_item ->> 'path') is null or (p_item ->> 'path') not like p_prefix || '%'
    or (p_item ->> 'poster_path' is not null and (p_item ->> 'poster_path') not like p_prefix || '%') then
    raise exception 'bad_media_path' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'kind', v_kind,
    'path', p_item ->> 'path',
    'mime', coalesce(v_mime, case when v_kind in ('video', 'video_note') then 'video/mp4' when v_kind = 'file' then 'application/octet-stream' else 'image/jpeg' end),
    'width', v_width,
    'height', v_height,
    'name', v_name,
    'size_bytes', v_size,
    'duration_ms', v_duration,
    'poster_path', case when v_kind in ('video', 'video_note') then p_item ->> 'poster_path' end
  );
end;
$$;

-- Group media: same as 20261203120000, minus video notes (DMs only).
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
    if item ->> 'kind' = 'video_note' then
      raise exception 'bad_media' using errcode = 'P0001';
    end if;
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

revoke all on function app.clean_media_item(jsonb, text), app.attach_media(uuid, uuid, uuid, jsonb)
from public, anon, authenticated;
