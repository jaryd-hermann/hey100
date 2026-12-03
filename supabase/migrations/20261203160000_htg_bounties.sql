-- htg.chat bounties (D48): founders earn cash for bringing in verified founders
-- at a revenue band. Everything that decides money lives here; the app and
-- web only read. The PostHog flag `bounties` hides the UI; the
-- `bounties_enabled` setting is the server-side kill switch.

insert into app.settings (key, value) values
  ('bounties_enabled', 'true'),
  ('bounty_monthly_budget_cents', '250000'),
  ('bounty_plan_multipliers', '{"member": 0.25, "pro": 1, "ultimate": 1.5}'),
  ('bounty_answer_window_days', '30'),
  ('bounty_answers_needed', '2'),
  ('bounty_max_active_accepts', '3'),
  ('bounty_accepter_min_age_days', '14'),
  ('bounty_payout_min_cents', '2500'),
  ('bounty_dm_gif_url', 'null')
on conflict (key) do nothing;

alter table public.moderation_actions drop constraint if exists moderation_actions_action_check;
alter table public.moderation_actions add constraint moderation_actions_action_check check (action in (
  'hide_message', 'unhide_message', 'hide_question', 'remove_from_group', 'ban', 'unban', 'reverify_revenue', 'dismiss',
  'bounty_upsert', 'bounty_approve', 'bounty_flag', 'bounty_void', 'bounty_mark_renewed', 'bounty_payout'
));

/* ---------------------------------------------------------------- */
/* Tables                                                           */
/* ---------------------------------------------------------------- */

create table public.bounties (
  id uuid primary key default gen_random_uuid(),
  band_id text not null references public.bands (id),
  category text references public.categories (slug),
  reward_cents integer not null check (reward_cents between 500 and 500000),
  slots integer not null check (slots between 1 and 500),
  ends_at timestamptz not null,
  status text not null default 'live' check (status in ('draft', 'live', 'closed')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint bounties_cash_bands check (band_id not in ('pre_revenue', 'b0_1k'))
);

create table public.bounty_accepts (
  id uuid primary key default gen_random_uuid(),
  bounty_id uuid not null references public.bounties (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  price_cents integer not null,
  show_on_board boolean not null default true,
  status text not null default 'active' check (status in ('active', 'withdrawn')),
  accepted_at timestamptz not null default now(),
  unique (bounty_id, user_id)
);

-- One claim per invited founder, ever (whoever's code they used).
create table public.bounty_claims (
  id uuid primary key default gen_random_uuid(),
  bounty_id uuid not null references public.bounties (id) on delete cascade,
  accept_id uuid not null references public.bounty_accepts (id) on delete cascade,
  inviter_id uuid not null references public.profiles (id) on delete cascade,
  invitee_id uuid not null unique references public.profiles (id) on delete cascade,
  redemption_id uuid references public.invite_redemptions (id) on delete set null,
  plan text not null check (plan in ('member', 'pro', 'ultimate')),
  amount_cents integer not null check (amount_cents >= 0),
  status text not null default 'reserved'
    check (status in ('reserved', 'qualified', 'payable', 'paid', 'void')),
  answers integer not null default 0,
  reserved_at timestamptz not null default now(),
  answer_deadline timestamptz not null,
  qualified_at timestamptz,
  renewed_at timestamptz,
  payable_at timestamptz,
  paid_at timestamptz,
  payout_id uuid,
  void_reason text,
  voided_at timestamptz,
  review boolean not null default false,
  review_reasons text[] not null default '{}',
  waitlist_checked_at timestamptz,
  updated_at timestamptz not null default now()
);

create index bounty_claims_inviter_idx on public.bounty_claims (inviter_id, status);
create index bounty_claims_bounty_idx on public.bounty_claims (bounty_id, status);

create table public.bounty_payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  method text not null default 'stripe' check (method in ('stripe', 'manual')),
  stripe_transfer_id text,
  error text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

alter table public.bounty_claims
  add constraint bounty_claims_payout_fkey foreign key (payout_id) references public.bounty_payouts (id) on delete set null;

-- Stripe Connect Express account per earner (web only, service role).
create table app.payout_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  stripe_account_id text not null unique,
  country text,
  details_submitted boolean not null default false,
  payouts_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- RevenueCat events the bounty engine needs (first renewal, refunds).
create table app.subscription_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  product_id text,
  event_at timestamptz not null default now()
);
create index subscription_events_user_idx on app.subscription_events (user_id, event_at);

alter table public.bounties enable row level security;
alter table public.bounty_accepts enable row level security;
alter table public.bounty_claims enable row level security;
alter table public.bounty_payouts enable row level security;
revoke all on public.bounties, public.bounty_accepts, public.bounty_claims, public.bounty_payouts from anon, authenticated;
revoke all on app.payout_accounts, app.subscription_events from anon, authenticated;

/* ---------------------------------------------------------------- */
/* Helpers                                                          */
/* ---------------------------------------------------------------- */

create or replace function app.bounties_on()
returns boolean
language sql
stable
security definer
set search_path = app
as $$
  select coalesce((select value = 'true'::jsonb from app.settings where key = 'bounties_enabled'), false);
$$;

create or replace function app.bounty_multiplier(p_plan text)
returns numeric
language sql
stable
security definer
set search_path = app
as $$
  select coalesce((select (value ->> p_plan)::numeric from app.settings where key = 'bounty_plan_multipliers'), 0);
$$;

create or replace function app.bounty_label(p_bounty uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select bd.label || ' ' || coalesce(c.label, 'Any')
  from public.bounties b
  join public.bands bd on bd.id = b.band_id
  left join public.categories c on c.slug = b.category
  where b.id = p_bounty;
$$;

create or replace function app.bounty_slots_taken(p_bounty uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer from public.bounty_claims where bounty_id = p_bounty and status <> 'void';
$$;

create or replace function app.bounty_budget_left()
returns bigint
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(app.setting_int('bounty_monthly_budget_cents'), 0)
    - coalesce((
      select sum(amount_cents) from public.bounty_claims
      where status <> 'void' and reserved_at >= date_trunc('month', now())
    ), 0);
$$;

-- Verified cash band (Stripe or RevenueCat, never GitHub or the review fixture).
create or replace function app.cash_band(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rc.band_id from public.revenue_connections rc
  where rc.user_id = p_user and rc.status = 'verified'
    and rc.provider in ('stripe', 'revenuecat') and not rc.is_fixture;
$$;

-- Why someone can't accept (null when they can).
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
    when p.created_at > now() - make_interval(days => coalesce(app.setting_int('bounty_accepter_min_age_days'), 14)) then 'too_new'
    when (
      select count(*) from public.bounty_accepts a join public.bounties b on b.id = a.bounty_id
      where a.user_id = p_user and a.status = 'active' and b.status = 'live' and b.ends_at > now()
    ) >= coalesce(app.setting_int('bounty_max_active_accepts'), 3) then 'too_many'
  end
  from public.profiles p where p.id = p_user;
$$;

create or replace function app.bounty_push(p_user uuid, p_key text, p_title text, p_body text)
returns void
language sql
security definer
set search_path = app
as $$
  select app.enqueue_push(p_user, 'bounty', 'bounty:' || p_key, p_title, p_body, '/bounties/mine');
$$;

/* ---------------------------------------------------------------- */
/* The engine: one function moves a claim forward                   */
/* ---------------------------------------------------------------- */

-- Called whenever something about the invitee changes. Creates the claim once
-- the invitee is verified in a band the inviter accepted (before the code was
-- used), on any paid plan, with a free slot and budget; then tracks answers,
-- the first renewal and voids.
create or replace function app.bounty_sync(p_invitee uuid)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  r public.invite_redemptions;
  c public.bounty_claims;
  inv public.profiles;
  v_band text;
  v_cat text;
  v_plan text;
  pick record;
  v_amount integer;
  v_answers integer;
  v_need integer := coalesce(app.setting_int('bounty_answers_needed'), 2);
  v_name text;
  v_label text;
begin
  select * into r from public.invite_redemptions where invitee_id = p_invitee;
  if r.id is null then
    return;
  end if;
  select * into inv from public.profiles where id = p_invitee;
  v_name := coalesce(nullif(split_part(inv.name, ' ', 1), ''), 'Your founder');
  v_plan := app.user_plan(p_invitee);

  select * into c from public.bounty_claims where invitee_id = p_invitee for update;

  if c.id is null then
    if not app.bounties_on() or v_plan = 'none' or inv.banned_at is not null then
      return;
    end if;
    v_band := app.cash_band(p_invitee);
    if v_band is null then
      return;
    end if;
    select category into v_cat from public.products where user_id = p_invitee;

    select a.id as accept_id, a.price_cents, b.id as bounty_id, b.slots into pick
    from public.bounty_accepts a
    join public.bounties b on b.id = a.bounty_id
    where a.user_id = r.inviter_id
      and a.status = 'active'
      and a.accepted_at < r.redeemed_at
      and b.status = 'live'
      and b.ends_at > now()
      and b.band_id = v_band
      and (b.category is null or b.category = v_cat)
      and app.bounty_slots_taken(b.id) < b.slots
    order by a.price_cents desc, a.accepted_at
    limit 1;
    if pick.accept_id is null then
      return;
    end if;

    v_amount := round(pick.price_cents * app.bounty_multiplier(v_plan));
    if v_amount <= 0 or app.bounty_budget_left() < v_amount then
      return;
    end if;

    insert into public.bounty_claims
      (bounty_id, accept_id, inviter_id, invitee_id, redemption_id, plan, amount_cents, answer_deadline)
    values
      (pick.bounty_id, pick.accept_id, r.inviter_id, p_invitee, r.id, v_plan, v_amount,
       now() + make_interval(days => coalesce(app.setting_int('bounty_answer_window_days'), 30)))
    returning * into c;

    v_label := app.bounty_label(pick.bounty_id);
    perform app.bounty_push(
      r.inviter_id, 'reserved:' || c.id, v_name || ' reserved your slot',
      v_name || ' joined on ' || initcap(v_plan) || ' · ' || v_label || '. ' || v_need || ' answers to go.'
    );
  end if;

  if c.status in ('paid', 'void') then
    return;
  end if;
  v_label := app.bounty_label(c.bounty_id);

  -- Voids: banned, refunded / expired before payable, missed the answer window.
  if inv.banned_at is not null
    or (c.status <> 'payable' and exists (
      select 1 from app.subscription_events e
      where e.user_id = p_invitee and e.type in ('REFUND', 'EXPIRATION') and e.event_at > c.reserved_at
    ))
    or (c.status = 'reserved' and c.answer_deadline < now()) then
    update public.bounty_claims
    set status = 'void', voided_at = now(), updated_at = now(),
        void_reason = case
          when inv.banned_at is not null then 'banned'
          when c.status = 'reserved' and c.answer_deadline < now() then 'no_answers'
          else 'refunded'
        end
    where id = c.id;
    perform app.bounty_push(
      c.inviter_id, 'void:' || c.id, 'Bounty void · ' || v_label,
      case
        when inv.banned_at is not null then v_name || '''s account was closed.'
        when c.status = 'reserved' and c.answer_deadline < now() then v_name || ' didn''t answer ' || v_need || ' questions in time.'
        else v_name || '''s subscription ended before renewal.'
      end
    );
    return;
  end if;

  -- Answers on different days, inside the window.
  select count(distinct dq.question_date)::integer into v_answers
  from public.messages m
  join public.daily_questions dq on dq.id = m.day_question_id
  where m.author_id = p_invitee and m.kind = 'answer'
    and m.hidden_at is null and m.deleted_at is null
    and m.created_at >= c.reserved_at and m.created_at <= c.answer_deadline;

  if v_answers > c.answers then
    update public.bounty_claims set answers = least(v_answers, v_need), updated_at = now() where id = c.id;
    if c.status = 'reserved' and v_answers < v_need then
      perform app.bounty_push(
        c.inviter_id, 'answer:' || c.id, v_name || ' answered',
        v_answers || ' of ' || v_need || ' answers done for your ' || v_label || ' bounty.'
      );
    end if;
  end if;

  if c.status = 'reserved' and v_answers >= v_need then
    update public.bounty_claims set status = 'qualified', qualified_at = now(), updated_at = now() where id = c.id;
    c.status := 'qualified';
    perform app.bounty_push(
      c.inviter_id, 'qualified:' || c.id, v_name || ' qualified',
      v_need || ' answers in. $' || (c.amount_cents / 100) || ' pays after their first renewal.'
    );
  end if;

  if c.renewed_at is null then
    update public.bounty_claims
    set renewed_at = (
      select min(e.event_at) from app.subscription_events e
      where e.user_id = p_invitee and e.type = 'RENEWAL' and e.event_at > c.reserved_at
    ), updated_at = now()
    where id = c.id
    returning renewed_at into c.renewed_at;
  end if;

  if c.status = 'qualified' and c.renewed_at is not null and not c.review then
    update public.bounty_claims set status = 'payable', payable_at = now(), updated_at = now() where id = c.id;
    perform app.bounty_push(
      c.inviter_id, 'payable:' || c.id, 'Paid · $' || (c.amount_cents / 100),
      v_name || ' renewed. $' || (c.amount_cents / 100) || ' moved to payable.'
    );
  end if;
end;
$$;

/* ---------------------------------------------------------------- */
/* Triggers that move claims                                        */
/* ---------------------------------------------------------------- */

create or replace function app.on_bounty_signal()
returns trigger
language plpgsql
security definer
set search_path = public, app
as $$
begin
  if tg_table_name = 'messages' then
    if new.kind = 'answer' then perform app.bounty_sync(new.author_id); end if;
  elsif tg_table_name = 'profiles' then
    perform app.bounty_sync(new.id);
  else
    perform app.bounty_sync(new.user_id);
  end if;
  return new;
exception when others then
  -- Money bookkeeping must never block a message, a purchase or a sign-in.
  raise warning 'bounty_sync failed: %', sqlerrm;
  return new;
end;
$$;

create trigger messages_bounty after insert on public.messages
  for each row execute function app.on_bounty_signal();
create trigger profiles_bounty after update of plan, banned_at on public.profiles
  for each row when (old.plan is distinct from new.plan or old.banned_at is distinct from new.banned_at)
  execute function app.on_bounty_signal();
create trigger revenue_bounty after insert or update of status, band_id on public.revenue_connections
  for each row execute function app.on_bounty_signal();
create trigger products_bounty after insert or update of category on public.products
  for each row execute function app.on_bounty_signal();
create trigger subscription_events_bounty after insert on app.subscription_events
  for each row execute function app.on_bounty_signal();

-- Daily: answer windows that closed, bounties that ended.
create or replace function app.bounty_daily()
returns integer
language plpgsql
security definer
set search_path = public, app
as $$
declare
  u uuid;
  n integer := 0;
begin
  update public.bounties set status = 'closed' where status = 'live' and ends_at <= now();
  for u in select invitee_id from public.bounty_claims where status = 'reserved' and answer_deadline < now() loop
    perform app.bounty_sync(u);
    n := n + 1;
  end loop;
  return n;
end;
$$;

/* ---------------------------------------------------------------- */
/* App RPCs                                                         */
/* ---------------------------------------------------------------- */

-- [B1] Board: live bounties, slots left, who's on it (opted in, not blocked).
create or replace function public.bounties_board()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'enabled', app.bounties_on(),
    'blocker', app.bounty_accept_blocker(auth.uid()),
    'code', (select code from public.invite_codes where user_id = auth.uid()),
    'multipliers', (select value from app.settings where key = 'bounty_plan_multipliers'),
    'my_active', (select count(*) from public.bounty_accepts a join public.bounties b on b.id = a.bounty_id
                  where a.user_id = auth.uid() and a.status = 'active' and b.status = 'live' and b.ends_at > now()),
    'items', coalesce((
      select jsonb_agg(item order by (item ->> 'reward_cents')::integer desc)
      from (
        select jsonb_build_object(
          'id', b.id,
          'band_id', b.band_id,
          'band_label', bd.label,
          'category', b.category,
          'category_label', c.label,
          'reward_cents', b.reward_cents,
          'slots', b.slots,
          'slots_left', greatest(b.slots - app.bounty_slots_taken(b.id), 0),
          'ends_at', b.ends_at,
          'accepted', exists (select 1 from public.bounty_accepts a where a.bounty_id = b.id and a.user_id = auth.uid() and a.status = 'active'),
          'hunters', coalesce((
            select jsonb_agg(app.public_author(a.user_id) order by a.accepted_at)
            from public.bounty_accepts a
            join public.profiles p on p.id = a.user_id
            where a.bounty_id = b.id and a.status = 'active' and a.show_on_board
              and p.banned_at is null and not app.is_blocked_pair(auth.uid(), a.user_id)
          ), '[]'::jsonb)
        ) as item
        from public.bounties b
        join public.bands bd on bd.id = b.band_id
        left join public.categories c on c.slug = b.category
        where b.status = 'live' and b.ends_at > now()
      ) items
    ), '[]'::jsonb)
  )
  where auth.uid() is not null;
$$;

-- [B2a] Accept: price locks now; only invites redeemed after this count.
create or replace function public.accept_bounty(p_bounty uuid, p_show boolean, p_agree boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
  b public.bounties;
  v_block text;
  v_accept uuid;
  v_thread uuid;
  official uuid := app.official_user_id();
  v_code text;
  v_label text;
  v_gif text;
  v_msg uuid;
  v_at timestamptz := now();
begin
  if me is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not coalesce(p_agree, false) then
    raise exception 'terms_required' using errcode = 'P0001';
  end if;
  v_block := app.bounty_accept_blocker(me);
  if v_block is not null then
    raise exception '%', v_block using errcode = 'P0001';
  end if;
  select * into b from public.bounties where id = p_bounty and status = 'live' and ends_at > now() for update;
  if b.id is null then
    raise exception 'bounty_closed' using errcode = 'P0001';
  end if;
  if app.bounty_slots_taken(b.id) >= b.slots then
    raise exception 'no_slots' using errcode = 'P0001';
  end if;

  insert into public.bounty_accepts (bounty_id, user_id, price_cents, show_on_board)
  values (b.id, me, b.reward_cents, coalesce(p_show, true))
  on conflict (bounty_id, user_id) do update
    set status = 'active', show_on_board = excluded.show_on_board
  returning id into v_accept;

  -- [B2b] Jaryd's DM: GIF, pointers, the link.
  v_thread := app.ensure_official_thread(me);
  if v_thread is not null and official is not null then
    perform app.deliver_welcome(me);
    select code into v_code from public.invite_codes where user_id = me;
    v_label := app.bounty_label(b.id);
    v_gif := (select value #>> '{}' from app.settings where key = 'bounty_dm_gif_url');

    insert into public.dm_messages (thread_id, sender_id, body, created_at)
    values (v_thread, official, 'You''re a bounty hunter now! 🎯', v_at)
    returning id into v_msg;
    if v_gif is not null and v_gif like 'https://%' then
      insert into public.dm_media (dm_message_id, kind, mime, url, preview_url)
      values (v_msg, 'gif', 'image/gif', v_gif, v_gif);
    end if;

    insert into public.dm_messages (thread_id, sender_id, body, created_at)
    values (v_thread, official,
      'Thanks for taking on the ' || v_label || ' bounty ($' || (b.reward_cents / 100) || '). Quick pointers:' || chr(10) || chr(10)
      || 'Think of 3 founders doing ' || split_part(v_label, ' ', 1) || ' who''d actually show up and answer. They need to answer '
      || coalesce(app.setting_int('bounty_answers_needed'), 2) || ' daily questions for this to count.' || chr(10) || chr(10)
      || 'Send them your link directly. If you post publicly, add "#referral".' || chr(10) || chr(10)
      || 'Payout lands after their first renewal. I read every reply.',
      v_at + interval '1 second');

    if v_code is not null then
      insert into public.dm_messages (thread_id, sender_id, body, created_at)
      values (v_thread, official, 'Your link: https://htg.chat/i/' || v_code, v_at + interval '2 seconds');
    end if;
    update public.dm_threads set last_message_at = v_at + interval '2 seconds' where id = v_thread;
    update public.dm_participants set hidden = false where thread_id = v_thread and user_id = me;
  end if;

  return jsonb_build_object('accept_id', v_accept, 'thread_id', v_thread, 'price_cents', b.reward_cents);
end;
$$;

create or replace function public.set_bounty_visibility(p_bounty uuid, p_show boolean)
returns void
language sql
security definer
set search_path = public
as $$
  update public.bounty_accepts set show_on_board = coalesce(p_show, true)
  where bounty_id = p_bounty and user_id = auth.uid();
$$;

-- [B3] My bounties: each accept with the founders it's tracking. Founders who
-- used the code but haven't matched yet show as "code used".
create or replace function public.my_bounties()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(row order by row ->> 'accepted_at' desc), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'bounty_id', b.id,
      'band_label', bd.label,
      'category_label', coalesce(c.label, 'Any'),
      'price_cents', a.price_cents,
      'accepted_at', a.accepted_at,
      'ends_at', b.ends_at,
      'status', b.status,
      'slots', b.slots,
      'slots_left', greatest(b.slots - app.bounty_slots_taken(b.id), 0),
      'show_on_board', a.show_on_board,
      'founders', coalesce((
        select jsonb_agg(f order by f ->> 'since' desc)
        from (
          select app.public_author(cl.invitee_id) || jsonb_build_object(
            'since', cl.reserved_at,
            'status', cl.status,
            'answers', cl.answers,
            'answers_needed', coalesce(app.setting_int('bounty_answers_needed'), 2),
            'amount_cents', cl.amount_cents,
            'plan', cl.plan,
            'answer_deadline', cl.answer_deadline,
            'renews_at', (select pl.plan_expires_at from public.profiles pl where pl.id = cl.invitee_id),
            'paid_at', cl.paid_at,
            'void_reason', cl.void_reason,
            'review', cl.review
          ) as f
          from public.bounty_claims cl
          where cl.accept_id = a.id
          union all
          select app.public_author(r.invitee_id) || jsonb_build_object(
            'since', r.redeemed_at,
            'status', 'code_used',
            'answers', 0,
            'answers_needed', coalesce(app.setting_int('bounty_answers_needed'), 2),
            'amount_cents', null,
            'verified', app.cash_band(r.invitee_id) is not null,
            'subscribed', app.user_plan(r.invitee_id) <> 'none'
          )
          from public.invite_redemptions r
          where r.inviter_id = a.user_id
            and r.redeemed_at > a.accepted_at
            and not exists (select 1 from public.bounty_claims x where x.invitee_id = r.invitee_id)
            and a.id = (
              select a2.id from public.bounty_accepts a2
              where a2.user_id = a.user_id and a2.status = 'active' and a2.accepted_at < r.redeemed_at
              order by a2.accepted_at desc limit 1
            )
        ) founders
      ), '[]'::jsonb)
    ) as row
    from public.bounty_accepts a
    join public.bounties b on b.id = a.bounty_id
    join public.bands bd on bd.id = b.band_id
    left join public.categories c on c.slug = b.category
    where a.user_id = auth.uid() and a.status = 'active'
  ) rows;
$$;

-- [B4] Earnings (read-only): payable, pending, paid, history.
create or replace function public.my_earnings()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select jsonb_build_object(
    'payable_cents', coalesce(sum(cl.amount_cents) filter (where cl.status = 'payable'), 0),
    'pending_cents', coalesce(sum(cl.amount_cents) filter (where cl.status in ('reserved', 'qualified')), 0),
    'paid_cents', coalesce(sum(cl.amount_cents) filter (where cl.status = 'paid'), 0),
    'min_payout_cents', coalesce(app.setting_int('bounty_payout_min_cents'), 2500),
    'next_payout', (date_trunc('week', now()) + interval '7 days')::date,
    'payouts_ready', coalesce((select pa.payouts_enabled from app.payout_accounts pa where pa.user_id = auth.uid()), false),
    'history', coalesce(jsonb_agg(jsonb_build_object(
      'id', cl.id,
      'name', (select coalesce(nullif(split_part(p.name, ' ', 1), ''), 'A founder') from public.profiles p where p.id = cl.invitee_id),
      'label', app.bounty_label(cl.bounty_id),
      'status', cl.status,
      'amount_cents', cl.amount_cents,
      'at', coalesce(cl.paid_at, cl.voided_at, cl.payable_at, cl.qualified_at, cl.reserved_at),
      'void_reason', cl.void_reason
    ) order by coalesce(cl.paid_at, cl.voided_at, cl.payable_at, cl.qualified_at, cl.reserved_at) desc) filter (where cl.id is not null), '[]'::jsonb)
  )
  from (select auth.uid() as me) x
  left join public.bounty_claims cl on cl.inviter_id = x.me
  where x.me is not null;
$$;

-- [B5] The invite splash discloses a possible reward.
create or replace function app.inviter_may_earn(p_inviter uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app
as $$
  select app.bounties_on() and exists (
    select 1 from public.bounty_accepts a join public.bounties b on b.id = a.bounty_id
    where a.user_id = p_inviter and a.status = 'active' and b.status = 'live' and b.ends_at > now()
  );
$$;

/* ---------------------------------------------------------------- */
/* Web: admin (is_admin) and payouts (service role)                 */
/* ---------------------------------------------------------------- */

create or replace function public.admin_bounties()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
begin
  if not app.is_admin(auth.uid()) and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'budget_cents', app.setting_int('bounty_monthly_budget_cents'),
    'budget_left_cents', app.bounty_budget_left(),
    'enabled', app.bounties_on(),
    'bounties', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'band_id', b.band_id, 'label', app.bounty_label(b.id), 'category', b.category,
        'reward_cents', b.reward_cents, 'slots', b.slots, 'slots_taken', app.bounty_slots_taken(b.id),
        'ends_at', b.ends_at, 'status', b.status, 'created_at', b.created_at,
        'hunters', (select count(*) from public.bounty_accepts a where a.bounty_id = b.id and a.status = 'active')
      ) order by b.created_at desc)
      from public.bounties b
    ), '[]'::jsonb),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cl.id, 'label', app.bounty_label(cl.bounty_id),
        'inviter', app.public_author(cl.inviter_id), 'invitee', app.public_author(cl.invitee_id),
        'invitee_email', (select u.email from auth.users u where u.id = cl.invitee_id),
        'status', cl.status, 'plan', cl.plan, 'amount_cents', cl.amount_cents, 'answers', cl.answers,
        'reserved_at', cl.reserved_at, 'answer_deadline', cl.answer_deadline, 'qualified_at', cl.qualified_at,
        'renewed_at', cl.renewed_at, 'payable_at', cl.payable_at, 'paid_at', cl.paid_at,
        'void_reason', cl.void_reason, 'review', cl.review, 'review_reasons', cl.review_reasons,
        'payouts_ready', coalesce((select pa.payouts_enabled from app.payout_accounts pa where pa.user_id = cl.inviter_id), false)
      ) order by cl.updated_at desc)
      from public.bounty_claims cl
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.admin_upsert_bounty(
  p_id uuid, p_band text, p_category text, p_reward_cents integer, p_slots integer, p_ends_at timestamptz, p_status text
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.bounties (band_id, category, reward_cents, slots, ends_at, status, created_by)
    values (p_band, nullif(p_category, ''), p_reward_cents, p_slots, p_ends_at, coalesce(p_status, 'live'), auth.uid())
    returning id into v_id;
  else
    update public.bounties
    set band_id = p_band, category = nullif(p_category, ''), reward_cents = p_reward_cents,
        slots = p_slots, ends_at = p_ends_at, status = coalesce(p_status, status)
    where id = p_id
    returning id into v_id;
  end if;
  insert into public.moderation_actions (admin_id, action, target_type, target_id, note)
  values (auth.uid(), 'bounty_upsert', 'bounty', v_id, p_band || ' ' || coalesce(p_category, 'any') || ' $' || (p_reward_cents / 100));
  return v_id;
end;
$$;

-- approve (clear review), void, mark_renewed (manual), flag.
create or replace function public.admin_bounty_claim(p_claim uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  c public.bounty_claims;
begin
  if not app.is_admin(auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into c from public.bounty_claims where id = p_claim for update;
  if c.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  if p_action = 'approve' then
    update public.bounty_claims set review = false, updated_at = now() where id = c.id;
  elsif p_action = 'flag' then
    update public.bounty_claims
    set review = true, review_reasons = array_append(review_reasons, coalesce(p_note, 'admin')), updated_at = now()
    where id = c.id;
  elsif p_action = 'void' and c.status <> 'paid' then
    update public.bounty_claims
    set status = 'void', void_reason = coalesce(p_note, 'admin'), voided_at = now(), updated_at = now()
    where id = c.id;
  elsif p_action = 'mark_renewed' then
    insert into app.subscription_events (user_id, type, product_id) values (c.invitee_id, 'RENEWAL', 'admin');
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;

  insert into public.moderation_actions (admin_id, action, target_type, target_id, note)
  values (auth.uid(), 'bounty_' || p_action, 'bounty_claim', c.id, p_note);
  perform app.bounty_sync(c.invitee_id);
end;
$$;

-- Service role: RevenueCat events from the webhook.
create or replace function public.admin_record_subscription_event(p_user uuid, p_type text, p_product text, p_at timestamptz)
returns void
language sql
security definer
set search_path = app
as $$
  insert into app.subscription_events (user_id, type, product_id, event_at)
  values (p_user, p_type, p_product, coalesce(p_at, now()));
$$;

-- Service role: claims whose invitee email still needs the waitlist check.
create or replace function public.admin_bounty_waitlist_queue()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'claim_id', cl.id, 'email', u.email, 'redeemed_at', r.redeemed_at
  )), '[]'::jsonb)
  from public.bounty_claims cl
  join auth.users u on u.id = cl.invitee_id
  left join public.invite_redemptions r on r.id = cl.redemption_id
  where cl.waitlist_checked_at is null and cl.status <> 'void';
$$;

create or replace function public.admin_bounty_waitlist_result(p_claim uuid, p_on_waitlist boolean, p_since timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update public.bounty_claims
  set waitlist_checked_at = now(),
      review = review or coalesce(p_on_waitlist, false),
      review_reasons = case when coalesce(p_on_waitlist, false)
        then array_append(review_reasons, 'waitlist since ' || to_char(p_since, 'YYYY-MM-DD'))
        else review_reasons end,
      updated_at = now()
  where id = p_claim;
$$;

-- Service role: payout accounts (Stripe Connect) and weekly payouts.
create or replace function public.admin_payout_account(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = app
as $$
  select to_jsonb(pa) from app.payout_accounts pa where pa.user_id = p_user;
$$;

create or replace function public.admin_set_payout_account(
  p_user uuid, p_account text, p_country text, p_details boolean, p_enabled boolean
)
returns void
language sql
security definer
set search_path = app
as $$
  insert into app.payout_accounts (user_id, stripe_account_id, country, details_submitted, payouts_enabled, updated_at)
  values (p_user, p_account, p_country, coalesce(p_details, false), coalesce(p_enabled, false), now())
  on conflict (user_id) do update set
    stripe_account_id = excluded.stripe_account_id,
    country = coalesce(excluded.country, payout_accounts.country),
    details_submitted = excluded.details_submitted,
    payouts_enabled = excluded.payouts_enabled,
    updated_at = now();
$$;

create or replace function public.admin_set_payout_status_by_account(p_account text, p_country text, p_details boolean, p_enabled boolean)
returns void
language sql
security definer
set search_path = app
as $$
  update app.payout_accounts
  set country = coalesce(p_country, country), details_submitted = coalesce(p_details, false),
      payouts_enabled = coalesce(p_enabled, false), updated_at = now()
  where stripe_account_id = p_account;
$$;

-- Earners due a payout this run: payable ≥ minimum, payouts enabled.
create or replace function public.admin_bounty_payouts_due()
returns jsonb
language sql
stable
security definer
set search_path = public, app
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', t.inviter_id, 'stripe_account_id', pa.stripe_account_id,
    'amount_cents', t.total, 'claim_ids', t.ids
  )), '[]'::jsonb)
  from (
    select inviter_id, sum(amount_cents)::integer as total, array_agg(id) as ids
    from public.bounty_claims
    where status = 'payable' and not review and payout_id is null
    group by inviter_id
  ) t
  join app.payout_accounts pa on pa.user_id = t.inviter_id and pa.payouts_enabled
  where t.total >= coalesce(app.setting_int('bounty_payout_min_cents'), 2500);
$$;

-- Records a payout and marks its claims paid (status 'paid' on success only).
create or replace function public.admin_record_bounty_payout(
  p_user uuid, p_claims uuid[], p_amount integer, p_method text, p_transfer text, p_error text
)
returns uuid
language plpgsql
security definer
set search_path = public, app
as $$
declare
  v_id uuid;
  v_ok boolean := p_error is null;
begin
  if not (app.is_admin(auth.uid()) or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.bounty_payouts (user_id, amount_cents, status, method, stripe_transfer_id, error, paid_at)
  values (p_user, p_amount, case when v_ok then 'paid' else 'failed' end, coalesce(p_method, 'stripe'), p_transfer, p_error,
          case when v_ok then now() end)
  returning id into v_id;
  if v_ok then
    update public.bounty_claims
    set status = 'paid', paid_at = now(), payout_id = v_id, updated_at = now()
    where id = any (p_claims) and inviter_id = p_user and status = 'payable';
    perform app.enqueue_push(
      p_user, 'bounty', 'bounty:payout:' || v_id,
      'Payout sent · $' || (p_amount / 100), 'On its way to your bank. It usually lands in 2–3 days.', '/bounties/earnings'
    );
  end if;
  return v_id;
end;
$$;

/* ---------------------------------------------------------------- */
/* Grants + schedule                                                */
/* ---------------------------------------------------------------- */

revoke all on function
  app.bounties_on(), app.bounty_multiplier(text), app.bounty_label(uuid), app.bounty_slots_taken(uuid),
  app.bounty_budget_left(), app.cash_band(uuid), app.bounty_accept_blocker(uuid),
  app.bounty_push(uuid, text, text, text), app.bounty_sync(uuid), app.on_bounty_signal(), app.bounty_daily(),
  app.inviter_may_earn(uuid)
from public, anon, authenticated;

revoke all on function
  public.bounties_board(), public.accept_bounty(uuid, boolean, boolean), public.set_bounty_visibility(uuid, boolean),
  public.my_bounties(), public.my_earnings(), public.admin_bounties(),
  public.admin_upsert_bounty(uuid, text, text, integer, integer, timestamptz, text),
  public.admin_bounty_claim(uuid, text, text),
  public.admin_record_subscription_event(uuid, text, text, timestamptz),
  public.admin_bounty_waitlist_queue(), public.admin_bounty_waitlist_result(uuid, boolean, timestamptz),
  public.admin_payout_account(uuid), public.admin_set_payout_account(uuid, text, text, boolean, boolean),
  public.admin_set_payout_status_by_account(text, text, boolean, boolean),
  public.admin_bounty_payouts_due(),
  public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text)
from public, anon;

grant execute on function
  public.bounties_board(), public.accept_bounty(uuid, boolean, boolean), public.set_bounty_visibility(uuid, boolean),
  public.my_bounties(), public.my_earnings(),
  public.admin_bounties(), public.admin_upsert_bounty(uuid, text, text, integer, integer, timestamptz, text),
  public.admin_bounty_claim(uuid, text, text), public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text)
to authenticated;

revoke execute on function
  public.admin_record_subscription_event(uuid, text, text, timestamptz),
  public.admin_bounty_waitlist_queue(), public.admin_bounty_waitlist_result(uuid, boolean, timestamptz),
  public.admin_payout_account(uuid), public.admin_set_payout_account(uuid, text, text, boolean, boolean),
  public.admin_set_payout_status_by_account(text, text, boolean, boolean),
  public.admin_bounty_payouts_due()
from authenticated;

grant execute on function
  public.admin_bounties(), public.admin_record_subscription_event(uuid, text, text, timestamptz),
  public.admin_bounty_waitlist_queue(), public.admin_bounty_waitlist_result(uuid, boolean, timestamptz),
  public.admin_payout_account(uuid), public.admin_set_payout_account(uuid, text, text, boolean, boolean),
  public.admin_set_payout_status_by_account(text, text, boolean, boolean),
  public.admin_bounty_payouts_due(), public.admin_record_bounty_payout(uuid, uuid[], integer, text, text, text)
to service_role;

do $$
begin
  perform cron.unschedule('htg-bounty-daily');
exception when others then null;
end $$;

do $$
begin
  perform cron.schedule('htg-bounty-daily', '15 * * * *', $cron$select app.bounty_daily()$cron$);
exception when others then
  raise notice 'pg_cron not available: %', sqlerrm;
end $$;

-- [B5] The code-entry preview says when the inviter may earn a reward.
create or replace function public.invite_code_status(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  who uuid := app.invite_inviter(p_code);
begin
  if who is null then
    return jsonb_build_object('valid', false, 'inviter', null);
  end if;
  return jsonb_build_object(
    'valid', true,
    'credits', app.setting_int('invite_peek_credits'),
    'may_earn', app.inviter_may_earn(who),
    'inviter', app.public_author(who) || jsonb_build_object(
      'verified', exists (select 1 from public.revenue_connections rc where rc.user_id = who and rc.status = 'verified'),
      'group_label', (select app.group_label(app.primary_group(who))),
      'member_since', (select created_at from public.profiles where id = who)
    )
  );
end;
$$;
