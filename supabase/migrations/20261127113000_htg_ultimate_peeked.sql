-- Ultimate visits are recorded as free peeks; once opened today the group reads as peeked_today
-- (no lock in the ladder or the carousel).
-- member | not_above | needs_plan | eavesdropping | beyond_plan | peeked_today |
-- needs_answer | out_of_peeks | peekable
create or replace function app.peek_state(p_user uuid, p_group uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  v_plan text := app.user_plan(p_user);
  v_above integer := app.bands_above(p_user, p_group);
begin
  if app.is_member(p_user, p_group) then
    return 'member';
  end if;
  if v_above is null or v_above <= 0 then
    return 'not_above';
  end if;
  if v_plan = 'none' or app.user_band(p_user) is null then
    return 'needs_plan';
  end if;
  if v_plan = 'ultimate' then
    if exists (select 1 from public.eavesdrops e where e.user_id = p_user and e.group_id = p_group) then
      return 'eavesdropping';
    end if;
    if not app.has_answered_any_today(p_user) then
      return 'needs_answer';
    end if;
    return case when app.peeked(p_user, p_group, app.group_today(p_group)) then 'peeked_today' else 'peekable' end;
  end if;
  if v_above > app.setting_int('pro_peek_band_range') then
    return 'beyond_plan';
  end if;
  if app.peeked(p_user, p_group, app.group_today(p_group)) then
    return 'peeked_today';
  end if;
  if app.peeks_left(p_user) <= 0 then
    return case when v_plan = 'member' then 'needs_plan' else 'out_of_peeks' end;
  end if;
  if not app.has_answered_any_today(p_user) then
    return 'needs_answer';
  end if;
  return 'peekable';
end;
$$;

revoke execute on function app.peek_state(uuid, uuid) from public, anon, authenticated;
