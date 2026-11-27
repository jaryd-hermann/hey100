-- [Crown] The member with the highest verified MRR in each group wears a crown.
-- Ranked on the real MRR even when they hide it; only the crown and the order
-- reach clients, never the amounts.

create or replace function app.group_crown(p_group uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.user_id
  from public.memberships m
  join public.revenue_connections rc on rc.user_id = m.user_id and rc.status = 'verified'
  where m.group_id = p_group and m.left_at is null and rc.mrr_cents > 0
  order by rc.mrr_cents desc, m.joined_at asc, m.user_id
  limit 1;
$$;

-- Which of these people hold the crown in a group they're active in (only p_group when given).
create or replace function public.crowned_users(p_ids uuid[], p_group uuid default null)
returns uuid[]
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(array_agg(distinct m.user_id), '{}')
  from public.memberships m
  where auth.uid() is not null
    and m.user_id = any (p_ids)
    and m.left_at is null
    and (p_group is null or m.group_id = p_group)
    and app.group_crown(m.group_id) = m.user_id;
$$;

-- Members of a group, highest real MRR first (no MRR last, then by name).
-- Same audience as the memberships table: members of the group and admins.
create or replace function public.group_member_order(p_group uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not (app.is_member(me, p_group) or app.is_admin(me)) then
    return '{}';
  end if;
  return coalesce((
    select array_agg(m.user_id order by rc.mrr_cents desc nulls last, m.joined_at asc, m.user_id)
    from public.memberships m
    left join public.revenue_connections rc on rc.user_id = m.user_id and rc.status = 'verified'
    where m.group_id = p_group and m.left_at is null
  ), '{}');
end;
$$;

revoke execute on function app.group_crown(uuid) from public, anon, authenticated;
revoke execute on function public.crowned_users(uuid[], uuid) from public, anon;
revoke execute on function public.group_member_order(uuid) from public, anon;
grant execute on function public.crowned_users(uuid[], uuid) to authenticated;
grant execute on function public.group_member_order(uuid) to authenticated;
