-- htg.chat (D52): the pending group sheet shows who's waiting (name + avatar,
-- the caller included, never MRR) and the group you're in meanwhile.

create or replace function app.pending_for(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'group_id', g.id,
    'status', 'pending',
    'label', app.group_label(g.id),
    'title', app.group_title(g.id),
    'band_id', g.band_id,
    'band_label', b.label,
    'category_label', case g.kind when 'category' then c.short_label when 'mixed' then 'Mixed' end,
    'min_members', app.group_open_min(),
    'waiting_for', greatest(app.group_open_min() - app.waitlist_count(g.id), 1),
    'since', w.created_at,
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'avatar_path', p.avatar_path) order by (p.id = p_user) desc, ow.created_at)
      from app.group_waitlist ow
      join public.profiles p on p.id = ow.user_id
      where ow.group_id = g.id and p.banned_at is null
    ), '[]'::jsonb),
    'holding', (
      select jsonb_build_object('group_id', hg.id, 'label', app.group_label(hg.id), 'title', app.group_title(hg.id))
      from public.memberships m
      join public.groups hg on hg.id = m.group_id and hg.status = 'active'
      where m.user_id = p_user and m.left_at is null
      order by m.is_primary desc, m.joined_at
      limit 1
    )
  )
  from app.group_waitlist w
  join public.groups g on g.id = w.group_id and g.status = 'pending'
  join public.bands b on b.id = g.band_id
  left join public.categories c on c.slug = g.category
  where w.user_id = p_user;
$$;

revoke all on function app.pending_for(uuid) from public, anon, authenticated;
