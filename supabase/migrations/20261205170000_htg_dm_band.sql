-- htg.chat: the DM header shows the other founder's revenue band (band only, never exact MRR).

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
        'product_name', pr.name,
        'band_label', (select b.label from public.bands b where b.id = app.user_band(o.id))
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
