-- [P3] Eavesdrop: Ultimate follows a group above (alerts + TLDR). Stopping is always allowed.

create or replace function public.set_eavesdrop(p_group uuid, p_on boolean, p_alerts boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  if not p_on then
    delete from public.eavesdrops where user_id = me and group_id = p_group;
    return jsonb_build_object('eavesdropping', false);
  end if;

  if app.is_member(me, p_group) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  if coalesce(app.bands_above(me, p_group), 0) <= 0 then
    raise exception 'not_above' using errcode = 'P0001';
  end if;
  if not app.can_eavesdrop(me, p_group) then
    raise exception 'needs_ultimate' using errcode = 'P0001';
  end if;

  insert into public.eavesdrops (user_id, group_id, alerts)
  values (me, p_group, coalesce(p_alerts, true))
  on conflict (user_id, group_id) do update set alerts = excluded.alerts;

  return jsonb_build_object('eavesdropping', true);
end;
$$;

revoke execute on function public.set_eavesdrop(uuid, boolean, boolean) from public, anon;
grant execute on function public.set_eavesdrop(uuid, boolean, boolean) to authenticated;
