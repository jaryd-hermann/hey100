-- [C4] What the share sheet previews before a link exists. Your own answers only.
create or replace function public.answer_share_preview(p_message uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'band_label', b.label,
    'question', dq.text,
    'body', m.body,
    'name', split_part(p.name, ' ', 1),
    'product_name', pr.name
  )
  from public.messages m
  join public.daily_questions dq on dq.id = m.day_question_id
  join public.groups g on g.id = m.group_id
  join public.bands b on b.id = g.band_id
  join public.profiles p on p.id = m.author_id
  left join public.products pr on pr.user_id = p.id
  where m.id = p_message
    and m.author_id = auth.uid()
    and m.kind = 'answer'
    and m.deleted_at is null and m.hidden_at is null;
$$;

revoke all on function public.answer_share_preview(uuid) from public, anon;
grant execute on function public.answer_share_preview(uuid) to authenticated;
