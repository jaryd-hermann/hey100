-- htg.chat: account deletion also removes copies of the person's words held
-- in other people's rows: bookmarks, quote/reply snapshots in DMs, TLDR top
-- answers and Ask citation excerpts, and public share cards (plan §11, the
-- privacy policy's "Deleting your account").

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

  select coalesce(array_agg(mm.path), '{}') into media_paths
  from public.message_media mm
  where mm.message_id = any (mine);

  select coalesce(array_agg(dm.path), '{}') into dm_paths
  from public.dm_media dm
  where dm.dm_message_id = any (mine_dm);

  delete from public.message_media where message_id = any (mine);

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
