-- D40: every founder's own code is live. DEMOHTG (D31) keeps working alongside personal
-- codes and still credits the official account; a personal code credits its owner.
-- Codes stay HTG-XXXX-XX from an alphabet without I, O, 0 or 1.

alter table public.invite_codes drop constraint if exists invite_codes_code_check;
alter table public.invite_codes
  add constraint invite_codes_code_check check (code ~ '^HTG-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$');

-- Profiles are only created by app.handle_new_user, which always issues a code; this
-- covers anything that slipped past it.
do $$
declare
  r record;
  tries integer;
begin
  for r in
    select p.id from public.profiles p
    where not exists (select 1 from public.invite_codes c where c.user_id = p.id)
  loop
    tries := 0;
    loop
      begin
        insert into public.invite_codes (code, user_id)
        values ('HTG-' || app.random_code(4) || '-' || app.random_code(2), r.id);
        exit;
      exception when unique_violation then
        tries := tries + 1;
        if tries > 8 then raise; end if;
      end;
    end loop;
  end loop;
end;
$$;

-- Typed or pasted codes: case, spaces and dashes don't matter, and the HTG prefix is optional.
create or replace function app.normalize_invite_code(p_code text)
returns text
language sql
immutable
as $$
  select case
    when s ~ '^HTG[A-Z0-9]{6}$' then 'HTG-' || substr(s, 4, 4) || '-' || substr(s, 8, 2)
    when s ~ '^[A-Z0-9]{6}$' then 'HTG-' || substr(s, 1, 4) || '-' || substr(s, 5, 2)
    else s
  end
  from (select regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g') as s) x;
$$;

-- Who a code belongs to, or null if it isn't valid. Only members who have access can invite.
create or replace function app.invite_inviter(p_code text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  raw text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  demo text := nullif(regexp_replace(upper(coalesce(app.setting_text('invite_demo_code'), '')), '[^A-Z0-9]', '', 'g'), '');
  who uuid;
begin
  if raw = '' then
    return null;
  end if;
  if demo is not null and raw = demo then
    return coalesce(
      app.official_user_id(),
      (select id from public.profiles where is_admin and banned_at is null order by created_at limit 1)
    );
  end if;
  select c.user_id into who
  from public.invite_codes c
  join public.profiles p on p.id = c.user_id
  where c.code = app.normalize_invite_code(p_code)
    and p.banned_at is null
    and (p.access_granted_at is not null or p.is_official or p.is_admin);
  return who;
end;
$$;

-- [C5] Your own code, credits earned and who came in.
create or replace function public.my_invites()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'code', (select code from public.invite_codes where user_id = auth.uid()),
    'credits_per_join', coalesce(app.setting_int('invite_peek_credits'), 3),
    'credits_earned', (select coalesce(sum(credits_granted), 0) from public.invite_redemptions where inviter_id = auth.uid()),
    'credits_left', app.peek_credits(auth.uid()),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'avatar_path', p.avatar_path,
        'product_name', pr.name,
        'band_label', case when r.joined_at is not null then b.label end,
        'joined_at', r.joined_at, 'redeemed_at', r.redeemed_at
      ) order by r.joined_at desc nulls last, r.redeemed_at desc)
      from public.invite_redemptions r
      join public.profiles p on p.id = r.invitee_id
      left join public.products pr on pr.user_id = p.id
      left join public.revenue_connections rc on rc.user_id = p.id and rc.status = 'verified'
      left join public.bands b on b.id = rc.band_id
      where r.inviter_id = auth.uid() and p.banned_at is null
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

revoke all on function app.normalize_invite_code(text), app.invite_inviter(text) from public, anon, authenticated;
revoke all on function public.my_invites() from public, anon;
grant execute on function public.my_invites() to authenticated;
