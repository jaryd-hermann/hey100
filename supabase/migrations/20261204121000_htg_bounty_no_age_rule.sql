-- D48: no account-age rule for accepting bounties. Paid + placed (via invite_blocker) and verified revenue are enough.
create or replace function app.bounty_accept_blocker(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public, app
as $$
  select case
    when not app.bounties_on() then 'paused'
    when p.banned_at is not null then 'banned'
    when app.invite_blocker(p_user) is not null then 'cannot_invite'
    when not exists (select 1 from public.revenue_connections rc where rc.user_id = p_user and rc.status = 'verified') then 'unverified'
    when (
      select count(*) from public.bounty_accepts a join public.bounties b on b.id = a.bounty_id
      where a.user_id = p_user and a.status = 'active' and b.status = 'live' and b.ends_at > now()
    ) >= coalesce(app.setting_int('bounty_max_active_accepts'), 3) then 'too_many'
  end
  from public.profiles p where p.id = p_user;
$$;

delete from app.settings where key = 'bounty_accepter_min_age_days';
