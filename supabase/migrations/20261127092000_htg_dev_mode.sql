-- htg.chat dev mode (D28): admin-only controls for testing on device. Seeded
-- test users are real rows written by the `dev-tools` edge function and
-- tracked per batch so they can be wiped before review/launch.

create table public.dev_seed_batches (
  id text primary key,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  user_ids uuid[] not null default '{}',
  group_ids uuid[] not null default '{}',
  day_ids uuid[] not null default '{}',
  dm_thread_ids uuid[] not null default '{}',
  stats jsonb not null default '{}'::jsonb
);

alter table public.dev_seed_batches enable row level security;
revoke all on public.dev_seed_batches from anon, authenticated;

create or replace function app.require_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = public, app
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or not app.is_admin(me) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return me;
end;
$$;

-- Simulate as Member / Pro / Ultimate. A real store purchase or sync-plan can overwrite it.
create or replace function public.dev_set_my_plan(p_plan text)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := app.require_admin();
begin
  if p_plan not in ('member', 'pro', 'ultimate') then
    raise exception 'bad_plan' using errcode = 'P0001';
  end if;
  update public.profiles set plan = p_plan, plan_expires_at = null where id = me;
end;
$$;

-- Peeks left: clears this week's peeks and tops credits up to p_credits.
create or replace function public.dev_reset_peeks(p_credits integer default 0)
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := app.require_admin();
  v_have integer;
begin
  delete from public.peeks where user_id = me and created_at >= now() - interval '7 days';
  v_have := coalesce((select sum(delta) from public.peek_credit_ledger where user_id = me), 0);
  if greatest(p_credits, 0) <> v_have then
    insert into public.peek_credit_ledger (user_id, delta, reason) values (me, greatest(p_credits, 0) - v_have, 'admin');
  end if;
end;
$$;

-- Not answered today: removes your answer (and its thread) from today's question in your primary group.
create or replace function public.dev_clear_my_answer_today()
returns void
language plpgsql
security definer
set search_path = public, app
as $$
declare
  me uuid := app.require_admin();
  v_day uuid := app.today_question(app.primary_group(me));
begin
  delete from public.messages where day_question_id = v_day and author_id = me and kind = 'answer';
end;
$$;

revoke all on function app.require_admin() from public;
revoke all on function public.dev_set_my_plan(text), public.dev_reset_peeks(integer), public.dev_clear_my_answer_today() from public, anon;
grant execute on function public.dev_set_my_plan(text), public.dev_reset_peeks(integer), public.dev_clear_my_answer_today() to authenticated;

update public.profiles
set is_admin = true
where id in (select id from auth.users where lower(email) in ('hermannjaryd@gmail.com', 'jaryd3@built.studio'));
