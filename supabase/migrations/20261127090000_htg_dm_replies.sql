-- htg.chat [C8] Reply to a specific DM (long-press → Reply).

alter table public.dm_messages
  add column reply_to_id uuid references public.dm_messages (id) on delete set null,
  add column reply_snapshot jsonb;

drop function public.send_dm(uuid, text, jsonb, uuid);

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

  -- Replying to a message in this thread keeps a copy, so the reply still reads if the original is deleted.
  if p_reply_to is not null then
    select jsonb_build_object(
      'body', left(dm.body, 300),
      'sender_id', dm.sender_id,
      'sender_name', (select name from public.profiles where id = dm.sender_id),
      'has_media', exists (select 1 from public.dm_media x where x.dm_message_id = dm.id)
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

revoke all on function public.send_dm(uuid, text, jsonb, uuid, uuid) from public, anon;
grant execute on function public.send_dm(uuid, text, jsonb, uuid, uuid) to authenticated;
