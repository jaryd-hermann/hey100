-- htg.chat [R8] "Questions asked" tab. Your own preview lists every question
-- you suggested; someone else sees the ones in groups they share with you, plus
-- picked questions from groups above them (already public on the ladder).

create or replace function public.profile_questions(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(row order by created_at desc), '[]'::jsonb)
  from (
    select
      qc.created_at,
      jsonb_build_object(
        'id', qc.id,
        'text', qc.text,
        'status', qc.status,
        'group_id', qc.group_id,
        'group_label', app.group_label(qc.group_id),
        'created_at', qc.created_at
      ) as row
    from public.question_candidates qc
    where qc.author_user_id = p_user
      and qc.source = 'member'
      and qc.hidden_at is null
      and auth.uid() is not null
      and not app.is_blocked_pair(auth.uid(), p_user)
      and not exists (select 1 from public.profiles where id = p_user and banned_at is not null)
      and (
        p_user = auth.uid()
        or app.is_member(auth.uid(), qc.group_id)
        or (qc.status = 'picked' and coalesce(app.bands_above(auth.uid(), qc.group_id), 0) > 0)
      )
    order by qc.created_at desc
    limit 30
  ) q;
$$;

revoke execute on function public.profile_questions(uuid) from public, anon;
grant execute on function public.profile_questions(uuid) to authenticated;
