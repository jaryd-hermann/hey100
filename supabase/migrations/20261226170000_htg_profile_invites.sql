-- htg.chat: Public profile invite provenance (who invited a founder + builders they added).
--
-- invite_redemptions has inviter-only RLS, so other founders read a safe public projection
-- through this security-definer RPC: inviter card (id, name, avatar, is_official) and
-- invited builders feed (band label only, never exact MRR), respecting bans, blocks, and
-- D56 fixture visibility.

create or replace function public.profile_invites(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  v_viewer_sees_fixtures boolean;
  v_inviter jsonb;
  v_invited jsonb;
begin
  if me is null or p_user is null then
    return null;
  end if;

  if not exists (select 1 from public.profiles where id = p_user and banned_at is null) then
    return null;
  end if;

  if me <> p_user and app.is_blocked_pair(me, p_user) then
    return null;
  end if;

  v_viewer_sees_fixtures := app.is_admin(me) or app.is_fixture_user(me);

  select jsonb_build_object(
    'id', inv.id,
    'name', inv.name,
    'avatar_path', inv.avatar_path,
    'is_official', inv.is_official
  )
  into v_inviter
  from public.invite_redemptions r
  join public.profiles inv on inv.id = r.inviter_id
  where r.invitee_id = p_user
    and inv.banned_at is null
    and (v_viewer_sees_fixtures or not app.is_fixture_user(inv.id));

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'name', f.name,
        'avatar_path', f.avatar_path,
        'is_official', f.is_official,
        'product_name', pr.name,
        'product_one_liner', pr.one_liner,
        'band_label', b.label,
        'redeemed_at', r.redeemed_at,
        'joined_at', r.joined_at
      )
      order by coalesce(r.joined_at, r.redeemed_at) desc, r.redeemed_at desc
    ),
    '[]'::jsonb
  )
  into v_invited
  from public.invite_redemptions r
  join public.profiles f on f.id = r.invitee_id
  left join public.products pr on pr.user_id = f.id
  left join public.revenue_connections rc on rc.user_id = f.id and rc.status = 'verified'
  left join public.bands b on b.id = rc.band_id
  where r.inviter_id = p_user
    and f.banned_at is null
    and (v_viewer_sees_fixtures or not app.is_fixture_user(f.id));

  return jsonb_build_object(
    'invited_by', v_inviter,
    'invited_count', jsonb_array_length(v_invited),
    'invited', v_invited
  );
end;
$$;

revoke all on function public.profile_invites(uuid) from public, anon;
grant execute on function public.profile_invites(uuid) to authenticated;
