-- Every outbox insert wakes send-push, so a burst (the 08:00 question drop
-- enqueues dozens at once) starts dozens of drains in parallel. Claiming only
-- read pending rows, so each drain sent the same rows again. Claims now move
-- rows to 'sending' under skip locked; a drain that dies mid-batch leaves rows
-- that become claimable again after five minutes.

alter table app.push_outbox drop constraint if exists push_outbox_status_check;
alter table app.push_outbox
  add constraint push_outbox_status_check
  check (status in ('pending', 'sending', 'sent', 'skipped', 'failed'));

alter table app.push_outbox add column if not exists claimed_at timestamptz;

create index if not exists push_outbox_sending_idx on app.push_outbox (claimed_at) where status = 'sending';

create or replace function public.admin_claim_push_batch(p_limit integer default 40)
returns jsonb
language sql
security definer
set search_path = app, public
as $$
  with picked as (
    select id from app.push_outbox
    where status = 'pending'
       or (status = 'sending' and claimed_at < now() - interval '5 minutes')
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 40), 80))
    for update skip locked
  ),
  claimed as (
    update app.push_outbox o
    set status = 'sending', claimed_at = now()
    from picked
    where o.id = picked.id
    returning o.*
  )
  select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]'::jsonb) from claimed c;
$$;

revoke all on function public.admin_claim_push_batch(integer) from public, anon, authenticated;
grant execute on function public.admin_claim_push_batch(integer) to service_role;
