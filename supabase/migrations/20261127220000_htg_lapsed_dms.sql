-- htg.chat: plan `none` (lapsed or not yet paid) keeps only the Jaryd DM
-- (plan §7, spec §8). Other DM threads stay readable but can't be opened or
-- written to until the subscription is back.

create or replace function app.can_dm(p_from uuid, p_to uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select p_from is not null
    and p_to is not null
    and p_from <> p_to
    and not app.is_blocked_pair(p_from, p_to)
    and not exists (select 1 from public.profiles where id in (p_from, p_to) and banned_at is not null)
    and (
      exists (select 1 from public.profiles where id in (p_from, p_to) and is_official)
      or (
        app.user_plan(p_from) <> 'none'
        and (app.shares_group(p_from, p_to) or app.dm_thread_between(p_from, p_to) is not null)
      )
    );
$$;

create or replace function app.dm_plan_gate()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if new.sender_id is not null
     and not exists (select 1 from public.dm_threads where id = new.thread_id and is_official)
     and app.user_plan(new.sender_id) = 'none' then
    raise exception 'plan_required' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists dm_plan_gate on public.dm_messages;
create trigger dm_plan_gate before insert on public.dm_messages
for each row execute function app.dm_plan_gate();

revoke execute on function app.dm_plan_gate() from public, anon, authenticated;
