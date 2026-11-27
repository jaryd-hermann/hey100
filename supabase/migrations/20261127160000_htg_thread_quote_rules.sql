-- Answers are discussed in threads, chat is answered with quotes (D35):
-- thread replies only hang off answers, quotes only point at chat messages,
-- and a thread reply shows in the group chat too unless the author opts out.

create or replace function public.post_message(
  p_group uuid,
  p_body text,
  p_media jsonb default '[]'::jsonb,
  p_parent uuid default null,
  p_also_in_group boolean default true,
  p_quoted uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''));
  day uuid;
  parent public.messages;
  v_kind text := 'chat';
  v_id uuid;
begin
  if not app.can_post(me, p_group) then
    raise exception 'cannot_post' using errcode = '42501';
  end if;
  if v_body = '' and coalesce(jsonb_array_length(p_media), 0) = 0 then
    raise exception 'empty' using errcode = 'P0001';
  end if;
  perform app.assert_clean(v_body);

  if p_parent is null then
    day := app.ensure_today_question(p_group);
    if not app.has_answered(me, day) then
      raise exception 'answer_first' using errcode = 'P0001';
    end if;
  else
    select * into parent from public.messages where messages.id = p_parent;
    if not found or parent.group_id <> p_group or parent.kind <> 'answer' or parent.deleted_at is not null then
      raise exception 'bad_parent' using errcode = 'P0001';
    end if;
    if not app.can_read_day(me, parent.day_question_id) then
      raise exception 'locked' using errcode = '42501';
    end if;
    v_kind := 'thread_reply';
    day := parent.day_question_id;
  end if;

  if p_quoted is not null and not exists (
    select 1 from public.messages q
    where q.id = p_quoted and q.group_id = p_group and q.kind = 'chat' and app.can_read_day(me, q.day_question_id)
  ) then
    raise exception 'bad_quote' using errcode = 'P0001';
  end if;

  insert into public.messages (group_id, author_id, day_question_id, kind, parent_id, also_in_group, quoted_message_id, body)
  values (p_group, me, day, v_kind, p_parent, p_parent is not null and coalesce(p_also_in_group, true), p_quoted, v_body)
  returning messages.id into v_id;

  perform app.attach_media(v_id, p_group, me, p_media);
  return v_id;
end;
$$;
